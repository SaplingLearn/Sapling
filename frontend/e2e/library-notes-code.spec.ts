/**
 * Journey: a student writes a program in a note's code block, the way they
 * would in a code editor, and finds it as they left it.
 *
 * `src/lib/notes/codeEditors.test.ts` covers the keys in jsdom. What it cannot
 * see is what this is for: real typing across both editors, the colours and the
 * fixed-width font, and that a save and a reload keep the code to the letter.
 *
 * Selectors: the `library-*` / `notes-*` testids (docs/frontend-testids.md).
 */
import { expectAccessible } from "./support/a11y";
import { expect, test } from "./support/fixtures";

test("code is typed, indented, coloured, saved and reopened", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/library");
  const row = page
    .locator('[data-testid^="library-doc-"]:not([data-testid="library-doc-menu"])')
    .first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.dblclick();

  const editor = page.getByTestId("notes-editor");
  await expect(editor.locator(":scope > p").first()).toBeVisible({ timeout: 30_000 });

  // Without its inline code button the bar is one line beside Clov's panel.
  await page.getByRole("button", { name: "Show Ask Clov" }).click();
  const bar = page.getByTestId("notes-toolbar");
  await expect(bar.getByRole("button", { name: "Inline code" })).toHaveCount(0);
  await expect.poll(async () => (await bar.boundingBox())?.height).toBeLessThan(56);

  await editor.locator(":scope > p").last().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.getByTestId("notes-insert").click();
  await page.getByRole("group", { name: "Insert" })
    .getByRole("button", { name: /Code Block/ }).click();

  // The caret is already in it. Enter keeps the indentation; Tab adds to it.
  const code = editor.locator(".blk.code").last();
  await expect(code.locator(".cm-content")).toBeFocused();
  // The language list is Sapling's own menu: the browser's was unreadable here.
  await code.getByRole("button", { name: "Code language: Auto-detect" }).click();
  const languages = page.getByRole("menu", { name: "Code language" });
  await expect(languages.getByRole("menuitemradio", { name: "Auto-detect" })).toBeFocused();
  await expectAccessible(page, "notes: a code block's language menu");
  await languages.getByRole("menuitemradio", { name: "Python" }).click();
  await expect(languages).toHaveCount(0);
  await expect(code.getByRole("button", { name: "Code language: Python" })).toBeFocused();
  await code.locator(".cm-content").click();
  const keys = page.keyboard;
  await keys.type("def area(r):");
  await expect(code.locator(".cm-line span").first()).toBeVisible();
  await keys.press("Enter");
  await keys.type("# of a circle");
  await keys.press("Enter");
  await keys.type("return 3.14 * r");
  await keys.press("Enter");
  await keys.press("Shift+Tab");
  await keys.type("if area(2) > 1:");
  await keys.press("Enter");
  await keys.press("Shift+Tab");
  await keys.press("Tab");

  await keys.type('print("big circle")');
  const want = 'def area(r):\n    # of a circle\n    return 3.14 * r\nif area(2) > 1:\n    print("big circle")';
  const stored = () => code.locator(".code-ed code").evaluate(el => el.textContent);
  expect(await stored()).toBe(want);

  const numbers = await code.locator(".cm-lineNumbers .cm-gutterElement").evaluateAll(all =>
    all.filter(g => (g as HTMLElement).style.visibility !== "hidden").map(g => g.textContent));
  expect(numbers).toEqual(["1", "2", "3", "4", "5"]);
  const colours = await code.locator(".cm-line span").evaluateAll(all =>
    new Set(all.map(s => getComputedStyle(s).color)).size);
  expect(colours, "keywords, names, numbers, text and comments differ").toBeGreaterThanOrEqual(5);
  expect(await code.locator(".cm-scroller").evaluate(el => getComputedStyle(el).fontFamily))
    .toContain("monospace");

  // Down off the last line is back in the note.
  const saved = page.waitForResponse(r =>
    r.request().method() === "PUT" && r.url().includes("/notes")
    && (r.request().postData() ?? "").includes("after the code"));
  await keys.press("ArrowDown");
  await keys.type("after the code");
  await expect(editor.locator(":scope > p", { hasText: "after the code" })).toBeVisible();

  const put = await saved;
  expect(put.ok()).toBe(true);
  expect(put.request().postData(), "the editor itself is never saved").not.toMatch(/cm-|code-found/);

  await page.reload();
  await expect(code.locator(".cm-content")).toBeVisible({ timeout: 30_000 });
  expect(await stored()).toBe(want);
});
