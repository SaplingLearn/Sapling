/**
 * Journey: the checklist button turns the line the student is on into a
 * checklist item, as the bulleted and numbered buttons do, and back again.
 *
 * `src/lib/notes/noteLists.test.ts` covers the lines it takes. This is what
 * jsdom cannot show: the toolbar taking the press without losing the caret, the
 * browser's own Enter in the new item, its own list command, and Ctrl+Z.
 *
 * Selectors: the `library-*` / `notes-*` testids (docs/frontend-testids.md).
 */
import { expect, test } from "./support/fixtures";

test("the checklist button works on the line the caret is in", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/library");
  const row = page
    .locator('[data-testid^="library-doc-"]:not([data-testid="library-doc-menu"])')
    .first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.dblclick();

  const editor = page.getByTestId("notes-editor");
  await expect(editor.locator(":scope > p").first()).toBeVisible({ timeout: 30_000 });
  const tool = (name: string) => page.getByTestId("notes-toolbar").getByRole("button", { name, exact: true });
  const keys = page.keyboard;
  const items = editor.locator("ul.check > li");
  const item = (text: string) => items.filter({ hasText: text });
  const line = (text: string) => editor.locator(":scope > p", { hasText: text });

  await editor.locator(":scope > p").last().click();
  await keys.press("End");
  await keys.press("Enter");
  await keys.type("Read chapter one");

  await tool("Checklist").click();
  await expect(item("Read chapter one")).toHaveCount(1);
  await expect(line("Read chapter one")).toHaveCount(0);
  await expect(tool("Checklist")).toHaveAttribute("aria-pressed", "true");
  await expect(tool("Bulleted list")).toHaveAttribute("aria-pressed", "false");

  // The caret stayed where it was, and Enter goes on with the list.
  await keys.type(" today");
  await keys.press("Enter");
  await keys.type("Do the reading quiz");
  await expect(item("Read chapter one today")).toHaveCount(1);
  await expect(item("Do the reading quiz").locator(".box")).toHaveCount(1);

  // Pressed again it is a line; Ctrl+Z and Ctrl+Y know about it.
  await tool("Checklist").click();
  await expect(line("Do the reading quiz")).toHaveCount(1);
  await keys.press("Control+z");
  await expect(item("Do the reading quiz")).toHaveCount(1);
  await keys.press("Control+y");
  await expect(line("Do the reading quiz")).toHaveCount(1);

  // Between bullets and a checklist, either way.
  await tool("Bulleted list").click();
  await expect(editor.locator("ul:not(.check) > li", { hasText: "Do the reading quiz" })).toHaveCount(1);
  const saved = page.waitForResponse(r =>
    r.request().method() === "PUT" && r.url().includes("/notes")
    && (r.request().postData() ?? "").includes('data-done=\\"1\\"'));
  await tool("Checklist").click();
  await expect(item("Do the reading quiz")).toHaveCount(1);
  await item("Do the reading quiz").locator(".box").click();
  expect((await saved).ok()).toBe(true);

  await page.reload();
  await expect(item("Do the reading quiz")).toHaveAttribute("data-done", "1", { timeout: 30_000 });
  await expect(item("Read chapter one today")).toHaveAttribute("data-done", "0");
});
