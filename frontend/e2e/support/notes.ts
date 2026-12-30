/** The way into a document's notes, for the journeys that work in them: its
 * row opens the document's page, and the page's Notes button the notes. */
import type { Page } from "@playwright/test";

import { expect } from "./fixtures";

/** Open the notes of one document from the Library, the first row if none is
 * named, and wait for something to write in. */
export async function openNotes(page: Page, documentId?: string): Promise<void> {
  // `library-doc-menu` shares the rows' prefix.
  const row = documentId
    ? page.getByTestId(`library-doc-${documentId}`)
    : page.locator('[data-testid^="library-doc-"]:not([data-testid="library-doc-menu"])').first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.dblclick();
  await page.getByTestId("library-document-notes").click({ timeout: 30_000 });
  await expect(page.getByTestId("notes-editor").locator(":scope > p").first()).toBeVisible({ timeout: 30_000 });
}
