/** The Library's upload, for the journeys that need a document with text in it
 * (the seeded documents hold a line each). */
import path from "node:path";

import type { Page } from "@playwright/test";

import { queryRaw } from "./db";
import { expect } from "./fixtures";

const SOURCE = "notes-source.pdf";

/** Upload the file through the Library, and return its document's id. */
export async function uploadSource(page: Page): Promise<string> {
  await page.goto("/library");
  await expect(page.getByTestId("library-upload")).toBeEnabled({ timeout: 30_000 });
  await page
    .locator('input[type="file"][accept=".pdf,.pptx,.docx,.xlsx"]')
    .setInputFiles(path.join(__dirname, "..", "fixtures", SOURCE));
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
