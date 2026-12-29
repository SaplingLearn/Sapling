/**
 * Journey: a document's own page in the Library. Upload a PDF, see its first
 * page on its row, open it, go from a concept to the page that names it, have
 * it read again, and add the file to a document that has none.
 *
 * WHAT IT NEEDS FROM THE STACK
 *
 * - Function mode, as upload.spec.ts: the upload and the second reading are
 *   the scripted pipeline (backend/agents/e2e_handlers/documents.py), whose two
 *   concepts are both named in fixtures/upload-journey.pdf.
 * - An object store. Pages, previews, Read again and Add the file are all the
 *   uploaded file itself, which services/blob_store.py keeps only when a store
 *   is configured (the four ORIGINALS_R2_* variables). scripts/e2e-up.sh
 *   configures none, so there a document reads `unavailable` and
 *   `requireStore` stops the journey with that reason. The first test needs
 *   no store.
 */
import path from "node:path";

import type { Page } from "@playwright/test";

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { BACKEND_URL, USER_ACTIVE } from "./support/stack";

const FIXTURE_PDF = path.join(__dirname, "fixtures", "upload-journey.pdf");
const FIXTURE_NAME = "upload-journey.pdf";
const CONCEPTS = ["Gradient Descent", "Learning Rate"];
/** A seeded PDF row with no file behind it (db/seed_local_rich.py). */
const SEEDED_DOC = "rich-doc-cs-syllabus";
const RUN_TIMEOUT = 60_000;

type Row = { id: string; blob_sha256: string | null };

async function documentRow(where: string, value: string): Promise<Row> {
  const rows = (await queryRaw(
    `SELECT id, blob_sha256 FROM documents WHERE ${where} = $1 AND user_id = $2 AND deleted_at IS NULL`,
    [value, USER_ACTIVE],
  )) as Row[];
  expect(rows).toHaveLength(1);
  return rows[0];
}

async function conceptNodes(): Promise<number> {
  const rows = (await queryRaw(
    "SELECT count(*)::int AS n FROM graph_nodes WHERE user_id = $1", [USER_ACTIVE],
  )) as { n: number }[];
  return rows[0].n;
}

async function expectFunctionMode(): Promise<void> {
  const health = (await (await fetch(`${BACKEND_URL}/api/health`)).json()) as { model_mode?: string };
  expect(health.model_mode, "The stack must run SAPLING_MODEL_MODE=function (make e2e-up)").toBe("function");
}

/** Stops with the reason where the stack keeps no files. */
async function requireStore(page: Page): Promise<void> {
  const res = await page.request.get(`/api/documents/user/${USER_ACTIVE}`);
  const { documents } = (await res.json()) as { documents: { id: string; original_state: string }[] };
  expect(
    documents.find(d => d.id === SEEDED_DOC)?.original_state,
    "This journey needs an object store: set ORIGINALS_R2_* for the slot's backend (see this file's header)",
  ).toBe("missing");
}

async function uploadFixture(page: Page): Promise<Row> {
  await expect(page.getByTestId("library-upload")).toBeEnabled();
  await page.getByTestId("library-upload-input").setInputFiles(FIXTURE_PDF);
  const where = page.getByTestId("library-upload-where");
  const courses = where.getByRole("radiogroup", { name: "Course" });
  await expect(courses).toBeVisible();
  if ((await courses.getByRole("radio", { checked: true }).count()) === 0) {
    await courses.getByRole("radio").first().click();
  }
  await page.getByTestId("library-upload-confirm").click();
  const done = where.getByRole("button", { name: "Done" });
  await expect(done).toBeEnabled({ timeout: RUN_TIMEOUT });
  await done.click();
  return documentRow("file_name", FIXTURE_NAME);
}

test("a row opens the document's page, and Library brings it back", async ({ page }) => {
  await page.goto("/library");
  const row = page.getByTestId(`library-doc-${SEEDED_DOC}`);
  await row.dblclick();
  await expect(page).toHaveURL(new RegExp(`/library/${SEEDED_DOC}$`));
  await expect(page.getByTestId("library-document-found")).toContainText("Recursion");
  await page.getByTestId("back-link").click();
  await expect(row).toBeVisible();

  await row.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("library-document-facts")).toContainText("Syllabus");

  await page.goto("/library/no-such-document");
  await expect(page.getByTestId("library-document-unknown")).toBeVisible();
});

test("upload, first page, concept to its page, read again", async ({ page }) => {
  await expectFunctionMode();
  await page.goto("/library");
  await requireStore(page);
  const doc = await uploadFixture(page);
  expect(doc.blob_sha256).toBeTruthy();

  await expect(page.getByTestId(`library-preview-${doc.id}`)).toHaveAttribute("data-phase", "shown");

  await page.getByTestId(`library-doc-${doc.id}`).dblclick();
  await expect(page.getByTestId("library-document-pages").locator("canvas").first()).toBeVisible();
  const concept = page.getByTestId("library-document-concept").filter({ hasText: CONCEPTS[0] }).getByRole("button");
  await concept.click();
  await expect(concept).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("pdf-page-mark").first()).toBeInViewport();

  const before = await conceptNodes();
  await page.getByTestId("library-document-read-again").click();
  await page.getByTestId("library-document-confirm-go").click();
  await expect(page.getByTestId("library-document-run-bar")).toBeVisible();
  await expect(page.getByTestId("library-document-changed")).toContainText("The same 2 concepts came up", { timeout: RUN_TIMEOUT });
  await expect(page.getByTestId("library-document-found").getByText("Still there")).toHaveCount(CONCEPTS.length);
  await expect(page.getByTestId("library-document-pages")).toBeVisible();
  expect(await conceptNodes()).toBe(before);
});

test("a document with no file takes one, and is not read until asked", async ({ page }) => {
  await page.goto(`/library/${SEEDED_DOC}`);
  await requireStore(page);
  await expect(page.getByTestId("library-document-add")).toBeVisible();
  expect((await documentRow("id", SEEDED_DOC)).blob_sha256).toBeNull();

  await page.getByTestId("library-document-add-input").setInputFiles(FIXTURE_PDF);
  await expect(page.getByTestId("library-document-added")).toBeVisible();
  await expect(page.getByTestId("library-document-pages")).toBeVisible();
  expect((await documentRow("id", SEEDED_DOC)).blob_sha256).toBeTruthy();
  // Its concepts are still the seeded ones: adding the file read nothing.
  await expect(page.getByTestId("library-document-found")).toContainText("Recursion");
  await expect(page.getByTestId("library-document-found")).not.toContainText(CONCEPTS[0]);
  await page.getByRole("button", { name: "Read it now" }).click();
  await expect(page.getByTestId("library-document-confirm")).toBeVisible();
});
