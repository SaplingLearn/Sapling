/**
 * Journey: folder uploads (#1038).
 *
 * A picked folder is never uploaded as a folder. Every PDF/DOCX/PPTX/XLSX in
 * it, subfolders included, becomes its own upload. Hidden and system files
 * are skipped without a word, and one toast counts the other files that were
 * left out (frontend/src/lib/upload/folderFiles.ts).
 *
 * The folder is built on disk per test and handed to the `webkitdirectory`
 * inputs with `setInputFiles(dir)`, which is the same change event a real
 * folder pick fires. Folder DROPS go through the entries API, which
 * Playwright cannot synthesise; `folderFiles.test.ts` and
 * `DocumentUploadModal.test.tsx` cover that path.
 *
 * The Library journey runs the real upload pipeline under the function-mode
 * seam: four files, more than `UPLOAD_CONCURRENCY` (3), so the fourth waits
 * for a slot and every one still lands exactly once.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { BACKEND_URL, USER_ACTIVE } from "./support/stack";

const FIXTURE_PDF = path.join(__dirname, "fixtures", "upload-journey.pdf");

/** Files the journeys upload; a run-unique stem keeps reruns apart. */
function folderNames(stem: string) {
  return {
    top: [`${stem}-a.pdf`, `${stem}-b.pdf`, `${stem}-c.pdf`],
    nested: `${stem}-d.pdf`,
  };
}

/**
 * course/
 *   a.pdf b.pdf c.pdf   (each with different trailing bytes, so no two share
 *                         a content hash)
 *   week2/d.pdf
 *   diagram.png         (unsupported: counted in the toast)
 *   .DS_Store           (system clutter: skipped silently)
 *   .git/stale-copy.pdf (under a dot-folder: skipped silently)
 */
function makeFolder(stem: string): string {
  const root = mkdtempSync(path.join(os.tmpdir(), "sapling-folder-"));
  const dir = path.join(root, "course");
  mkdirSync(path.join(dir, "week2"), { recursive: true });
  mkdirSync(path.join(dir, ".git"), { recursive: true });
  const pdf = readFileSync(FIXTURE_PDF);
  const names = folderNames(stem);
  const write = (rel: string, i: number) =>
    writeFileSync(path.join(dir, rel), Buffer.concat([pdf, Buffer.from(`\n% ${stem} ${i}\n`)]));
  names.top.forEach((n, i) => write(n, i));
  write(path.join("week2", names.nested), 9);
  write(path.join(".git", "stale-copy.pdf"), 10);
  writeFileSync(path.join(dir, "diagram.png"), "not a png");
  writeFileSync(path.join(dir, ".DS_Store"), "junk");
  return dir;
}

let folder: string;
let stem: string;

test.beforeEach(() => {
  stem = `folder-${Date.now().toString(36)}`;
  folder = makeFolder(stem);
});

test.afterEach(() => {
  rmSync(path.dirname(folder), { recursive: true, force: true });
});

test("Upload Folder adds every supported file in the folder, a few at a time", async ({ page }) => {
  const health = (await (await fetch(`${BACKEND_URL}/api/health`)).json()) as { model_mode?: string };
  expect(health.model_mode, "this journey runs the upload pipeline; boot the stack in function mode").toBe("function");

  await page.goto("/library");
  await expect(page.getByTestId("library-upload")).toBeEnabled();
  // Upload → Upload Folder opens the folder picker.
  await page.getByTestId("library-upload").click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("library-upload-folder").click();
  await (await chooser).setFiles(folder);

  // The hidden files say nothing; the one PNG is counted.
  await expect(page.getByText("Skipped 1 file that isn't PDF, DOCX, PPTX or XLSX.")).toBeVisible();

  const names = folderNames(stem);
  const all = [...names.top, names.nested];
  const where = page.getByTestId("library-upload-where");
  await expect(where).toBeVisible();
  for (const n of all) await expect(where).toContainText(n.replace(/\.pdf$/, ""));
  await expect(where).toContainText(`these ${all.length} documents`);
  await expect(where).not.toContainText("stale-copy");
  await expect(where).not.toContainText("diagram");

  const courses = where.getByRole("radiogroup", { name: "Course" });
  if ((await courses.getByRole("radio", { checked: true }).count()) === 0) {
    await courses.getByRole("radio").first().click();
  }
  await page.getByTestId("library-upload-confirm").click();

  await expect(where.getByRole("button", { name: "Done" })).toBeEnabled({ timeout: 120_000 });
  await expect(where).not.toContainText("Waiting to upload");

  // Each file landed once, as its own document, for this student.
  const rows = (await queryRaw(
    `SELECT file_name, count(*)::int AS n
       FROM documents
      WHERE user_id = $1 AND file_name = ANY($2::text[]) AND deleted_at IS NULL
      GROUP BY file_name
      ORDER BY file_name`,
    [USER_ACTIVE, all],
  )) as { file_name: string; n: number }[];
  expect(rows).toEqual([...all].sort().map(file_name => ({ file_name, n: 1 })));
});

test("the course materials modal takes a folder, capped at five files", async ({ page }) => {
  // Two more PDFs: six supported files, one past the modal's cap.
  const pdf = readFileSync(FIXTURE_PDF);
  writeFileSync(path.join(folder, `${stem}-e.pdf`), pdf);
  writeFileSync(path.join(folder, `${stem}-f.pdf`), pdf);

  await page.goto("/calendar");
  await page.getByRole("button", { name: "Import syllabus" }).click();
  await expect(page.getByTestId("upload-modal")).toBeVisible();
  await page.getByTestId("upload-modal-folder-input").setInputFiles(folder);

  await expect(page.getByTestId("upload-modal-file-row-4")).toBeVisible();
  await expect(page.getByTestId("upload-modal-file-row-5")).toHaveCount(0);
  await expect(page.getByText(/Added 5 files; 1 file was left out \(5 at a time\)\./)).toBeVisible();
});
