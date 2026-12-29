/**
 * Journey: a student opens an upload, sees the file itself, and asks for notes.
 *
 * With flag `library_workspace` a document has no notes until the student asks.
 * What the unit tests cannot see: the real file drawn from the real bytes, the
 * notes arriving a section at a time over a real stream, and what the database
 * holds after Stop.
 *
 * Selectors: the `library-*` / `original-*` / `notes-*` testids
 * (docs/frontend-testids.md).
 */
import { expectAccessible } from "./support/a11y";
import { queryRaw, setFlagDefault } from "./support/db";
import { expect, test } from "./support/fixtures";
import { uploadSource } from "./support/library";

const FIRST = "1. What a Determinant Measures";
const LAST = "Questions to Review";

const notesRows = (id: string) =>
  queryRaw("SELECT draft_part FROM document_notes WHERE document_id = $1", [id]) as
    Promise<{ draft_part: number | null }[]>;

test.beforeEach(async () => { await setFlagDefault("library_workspace", "on"); });

test("one click opens the file; notes are written on request, stopped and finished", async ({ page }) => {
  // An upload, a paced draft in two runs and a reload, after the database reset.
  test.setTimeout(180_000);
  const id = await uploadSource(page);
  const row = page.getByTestId(`library-doc-${id}`);
  await expect(row.getByTestId("library-notes-mark")).toHaveCount(0);

  // ── The original ──────────────────────────────────────────────────────
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/library/${id}$`));
  await expect(page.locator(".textLayer").first()).toContainText(/\w/, { timeout: 30_000 });
  await expect(page.getByTestId("original-notes")).toHaveText(/Create Notes/);
  expect(await notesRows(id), "looking at a file writes nothing").toHaveLength(0);
  await expectAccessible(page, "original");

  // ── Written while the student watches, and stopped ────────────────────
  await page.getByTestId("original-notes").click();
  const editor = page.getByTestId("notes-editor");
  await expect(page.getByTestId("notes-writing")).toBeVisible({ timeout: 30_000 });
  await expect(editor.getByText("signed volume").first()).toBeVisible({ timeout: 30_000 });
  await expect(editor).toHaveAttribute("contenteditable", "false");
  expect(new URL(page.url()).search, "a reload must not ask again").toBe("");
  await page.getByTestId("notes-stop").click();
  await expect(page.getByTestId("notes-unfinished")).toBeVisible({ timeout: 30_000 });
  await expect(editor.getByText(LAST)).toHaveCount(0);
  expect((await notesRows(id))[0].draft_part).toBe(1);
  await expectAccessible(page, "notes, unfinished");

  // ── Carried on, without a section twice ───────────────────────────────
  await page.getByTestId("notes-continue").click();
  await expect(page.getByTestId("notes-unfinished")).toHaveCount(0, { timeout: 60_000 });
  await expect(page.getByTestId("notes-writing")).toHaveCount(0, { timeout: 60_000 });
  await expect(editor.getByRole("heading", { name: LAST })).toHaveCount(1);
  await expect(editor.getByRole("heading", { name: FIRST })).toHaveCount(1);
  await expect(editor).toHaveAttribute("contenteditable", "true");
  expect((await notesRows(id))[0].draft_part).toBeNull();
  await page.reload();
  await expect(editor.getByRole("heading", { name: LAST })).toHaveCount(1, { timeout: 30_000 });

  // ── Between the two, and the Library's mark ───────────────────────────
  await page.getByTestId("notes-original").click();
  await expect(page.getByTestId("original-notes")).toHaveText(/Open Notes/, { timeout: 30_000 });
  await page.getByTestId("original-back").click();
  await row.getByTestId("library-notes-mark").click();
  await expect(page).toHaveURL(new RegExp(`/library/${id}/notes$`));
});

test("a document with too little to read offers a blank page, not an error to retry", async ({ page }) => {
  const id = "rich-doc-bio-studyguide";
  await queryRaw("DELETE FROM document_notes WHERE document_id = $1", [id]);
  await page.goto(`/library/${id}/notes`);
  await expect(page.getByTestId("notes-offer")).toBeVisible({ timeout: 30_000 });
  await expectAccessible(page, "notes, offered");
  await page.getByTestId("notes-create").click();
  await expect(page.getByTestId("notes-offer").getByRole("alert")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByTestId("notes-create")).toHaveCount(0);

  await page.getByTestId("notes-write-own").click();
  await page.keyboard.type("words of my own");
  await expect.poll(async () => (await notesRows(id)).length).toBe(1);
  await expect(page.getByTestId("notes-save-state")).toHaveText(/saved/i, { timeout: 15_000 });
  await page.reload();
  await expect(page.getByTestId("notes-editor")).toContainText("words of my own", { timeout: 30_000 });
});
