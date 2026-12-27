/**
 * Journey: a student writes a toggle and a practice question with the keyboard,
 * and finds the question closed when they come back to it.
 *
 * `src/lib/notes/toggles.test.ts` covers each key in jsdom. What it cannot see
 * is what this is for: the lines the browser splits itself, the prompts the
 * stylesheet paints, and whether the save and reload keep it all.
 *
 * Selectors: the `library-*` / `notes-*` testids (docs/frontend-testids.md).
 */
import { expect, test } from "./support/fixtures";

test("a toggle and a practice question are written, saved and reopened", async ({ page }) => {
  await page.goto("/library");
  const row = page
    .locator('[data-testid^="library-doc-"]:not([data-testid="library-doc-menu"])')
    .first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.dblclick();

  const editor = page.getByTestId("notes-editor");
  await expect(editor.locator(":scope > p").first()).toBeVisible({ timeout: 30_000 });

  // A toggle, by its shortcut: Enter goes in, and an empty line comes out.
  await editor.locator(":scope > p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("> Worked example");
  await page.keyboard.press("Enter");
  await page.keyboard.type("step one");
  await page.keyboard.press("Enter");
  await page.keyboard.type("step two");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.type("after the toggle");

  const toggle = editor.locator('.blk[data-blk="toggle"]').filter({ hasText: "Worked example" });
  await expect(toggle.locator(".tg-title")).toHaveText("Worked example");
  await expect(toggle.locator(".tg-body > p")).toHaveText(["step one", "step two"]);
  await expect(editor.locator(":scope > p", { hasText: "after the toggle" })).toBeVisible();

  // A question, from the menu: the caret is already in it, and it is open.
  await page.getByTestId("notes-insert").click();
  await page.getByRole("group", { name: "Insert" })
    .getByRole("button", { name: /Practice Question/ }).click();
  await page.keyboard.type("What is 3!?");
  const question = editor.locator('.blk[data-blk="qa"]').filter({ hasText: "What is 3!?" });
  const prompt = await question.locator(".tg-body > p")
    .evaluate(p => getComputedStyle(p, "::before").content);
  expect(prompt, "the answer's place is marked").toBe('"Answer"');

  const saved = page.waitForResponse(r =>
    r.request().method() === "PUT" && r.url().includes("/notes")
    && (r.request().postData() ?? "").includes("six ways"));
  await page.keyboard.press("Enter");
  await page.keyboard.type("six ways");
  await expect(question.getByText("six ways")).toBeVisible();
  expect((await saved).ok()).toBe(true);

  // Back to study: the toggle is as it was left, and the answer is hidden.
  await page.reload();
  await expect(question.locator(".tg-title")).toBeVisible({ timeout: 30_000 });
  await expect(toggle.getByText("step two")).toBeVisible();
  await expect(question.getByText("six ways")).toBeHidden();
  await question.getByRole("button", { name: "Show or hide" }).click();
  await expect(question.getByText("six ways")).toBeVisible();
});
