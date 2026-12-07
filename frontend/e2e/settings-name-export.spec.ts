/**
 * Regression journey: on /settings, a new Display name is still there after a
 * reload, and Export hands the student a complete file.
 *
 * Both were broken together for every student:
 *
 * - Display name. The field sent `display_name`; the PATCH body had no such
 *   field, so the server answered 200 and saved nothing. The page looked
 *   saved until the next load.
 * - Export. The export read `gradescope_course_links` by `user_id`, a column
 *   the table lost when it was re-keyed by enrollment (0027). PostgREST
 *   answered 400 in the middle of the stream, the JSON was cut off, and the
 *   page said "Couldn't export your data".
 *
 * The export failed on the missing column, not on any row, so this journey
 * needs no Gradescope link in the seed.
 */
import { readFile } from "node:fs/promises";

import { expect, test } from "./support/fixtures";
import { USER_ACTIVE } from "./support/stack";

const NEW_NAME = "Ada Byron King";

test("settings: a new display name survives a reload, and Export downloads a complete file", async ({
  page,
}) => {
  await page.goto("/settings");
  const name = page.getByLabel("Display name");
  await expect(name).toBeVisible();
  await expect(name).not.toHaveValue(NEW_NAME);

  const saved = page.waitForResponse(
    (res) =>
      res.request().method() === "PATCH" && new URL(res.url()).pathname === `/api/profile/${USER_ACTIVE}`,
  );
  await name.fill(NEW_NAME);
  await name.blur();
  expect((await saved).status()).toBe(200);

  await page.reload();
  await expect(page.getByLabel("Display name")).toHaveValue(NEW_NAME);

  await page.getByTestId("settings-tab-data").click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export", exact: true }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("sapling-export.json");

  // A cut-off stream is not valid JSON, so parsing it is the check.
  const doc = JSON.parse(await readFile(await file.path(), "utf8"));
  expect(doc.user.id).toBe(USER_ACTIVE);
  expect(Array.isArray(doc.tables.gradescope_course_links)).toBe(true);
  // The export reads the same profile row the name was just saved to.
  expect(doc.user).toMatchObject({ name: NEW_NAME, first_name: "Ada", last_name: "Byron King" });
});
