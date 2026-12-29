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
import type { Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { uploadSource } from "./support/library";
import { BACKEND_URL } from "./support/stack";

const MINE = "words of my own";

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

  await typeAndRegenerate(page, await uploadSource(page));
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
