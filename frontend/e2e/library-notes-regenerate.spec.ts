/**
 * Journey: a student regenerates their notes and gets their own writing back.
 *
 * What the unit tests cannot see is what this is for: the last words typed
 * reach the server before the draft replaces them, and the notes that were
 * replaced are still there after a reload.
 *
 * The seeded documents hold a line of text each, too little to draft from, so
 * the first journey uploads a file of its own and the second uses one of them
 * to check that a refusal costs the student nothing.
 *
 * Selectors: the `library-*` / `notes-*` testids (docs/frontend-testids.md).
 */
import path from "node:path";

import type { Page } from "@playwright/test";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { BACKEND_URL } from "./support/stack";

const SOURCE = "notes-source.pdf";
const MINE = "words of my own";

/** Upload the file through the Library, and return its document's id. */
async function upload(page: Page): Promise<string> {
  await page.goto("/library");
  await expect(page.getByTestId("library-upload")).toBeEnabled({ timeout: 30_000 });
  await page
    .locator('input[type="file"][accept=".pdf,.pptx,.docx,.xlsx"]')
    .setInputFiles(path.join(__dirname, "fixtures", SOURCE));
  const where = page.getByTestId("library-upload-where");
  const courses = where.getByRole("radiogroup", { name: "Course" });
  await expect(courses).toBeVisible();
  if ((await courses.getByRole("radio", { checked: true }).count()) === 0) {
    await courses.getByRole("radio").first().click();
  }
  await page.getByTestId("library-upload-confirm").click();
  const done = where.getByRole("button", { name: "Done" });
  await expect(done).toBeEnabled({ timeout: 120_000 });
  await done.click();
  const rows = (await queryRaw(
    "SELECT id FROM documents WHERE file_name = $1 AND deleted_at IS NULL", [SOURCE],
  )) as { id: string }[];
  expect(rows).toHaveLength(1);
  return rows[0].id;
}

async function menu(page: Page, item: string) {
  await page.getByTestId("notes-actions").click();
  await page.getByTestId(item).click();
}

/** Open a document's notes, then regenerate them with words typed between the
 * two presses, so nothing has saved those words when the second one lands. */
async function typeAndRegenerate(page: Page, documentId: string) {
  await page.getByTestId(`library-doc-${documentId}`).dblclick();
  const first = page.getByTestId("notes-editor").locator(":scope > p").first();
  await expect(first).toBeVisible({ timeout: 30_000 });
  await menu(page, "notes-regenerate");
  await expect(page.getByTestId("notes-regenerate-confirm")).toBeVisible();
  await first.click();
  await page.keyboard.press("End");
  await page.keyboard.type(` ${MINE}`);
  await menu(page, "notes-regenerate");
}

test("notes a Regenerate replaced come back, at once and after a reload", async ({ page }) => {
  // An upload, a draft, three trips back and a reload, after the database reset.
  test.setTimeout(180_000);
  const health = (await (await fetch(`${BACKEND_URL}/api/health`)).json()) as { model_mode?: string };
  expect(health.model_mode, "this journey drafts notes; boot the stack in function mode").toBe("function");

  await typeAndRegenerate(page, await upload(page));
  const editor = page.getByTestId("notes-editor");
  const mine = editor.getByText(MINE);

  const undo = page.getByTestId("notes-toast-undo");
  await expect(undo).toBeVisible({ timeout: 30_000 });
  await expect(mine).toHaveCount(0);
  await undo.click();
  await expect(mine).toBeVisible();

  // The draft was kept too: going back once more reaches it, and it lasts.
  await menu(page, "notes-restore");
  await expect(mine).toHaveCount(0);
  await page.reload();
  await expect(editor.locator(":scope > p").first()).toBeVisible({ timeout: 30_000 });
  await expect(mine).toHaveCount(0);
  await menu(page, "notes-restore");
  await expect(mine).toBeVisible();
});

test("a Regenerate with too little to draft from leaves the notes alone", async ({ page }) => {
  await page.goto("/library");
  await typeAndRegenerate(page, "rich-doc-bio-studyguide");
  const mine = page.getByTestId("notes-editor").getByText(MINE);

  await expect(page.getByText("Your notes have not changed.")).toBeVisible({ timeout: 30_000 });
  await expect(mine).toBeVisible();
  await page.reload();
  await expect(mine).toBeVisible({ timeout: 30_000 });
});
