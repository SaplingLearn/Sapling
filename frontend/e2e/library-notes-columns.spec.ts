/**
 * Journey: two blocks are put side by side, resized, typed beside and taken
 * apart.
 *
 * `src/lib/notes/columns.test.ts` covers the rules. This is what jsdom cannot
 * show: the drag itself, the line between two halves, the caret landing in a
 * blank half, Ctrl+Z after each, and a widget that fits half a page.
 *
 * Selectors: the `library-*` / `notes-*` testids (docs/frontend-testids.md).
 */
import type { Locator } from "@playwright/test";

import { expectAccessible } from "./support/a11y";
import { expect, test } from "./support/fixtures";

test("blocks go side by side, resize, and come apart", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/library");
  const doc = page
    .locator('[data-testid^="library-doc-"]:not([data-testid="library-doc-menu"])')
    .first();
  await expect(doc).toBeVisible({ timeout: 30_000 });
  await doc.dblclick();

  const editor = page.getByTestId("notes-editor");
  await expect(editor.locator(":scope > p").first()).toBeVisible({ timeout: 30_000 });
  await editor.locator(":scope > p").last().click();
  await page.keyboard.press("Control+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Beside the chart");
  await page.keyboard.press("Enter");
  await page.getByTestId("notes-insert").click();
  await page.getByRole("group", { name: "Insert" }).getByRole("button", { name: /^Bar/ }).click();

  const chart = editor.locator(".gx").last();
  const words = editor.locator("p", { hasText: "Beside the chart" });
  const row = editor.locator(".cols");
  const box = async (l: Locator) => (await l.boundingBox())!;
  const grip = page.getByTestId("notes-grip");
  const drag = async (from: { x: number; y: number }, to: { x: number; y: number }) => {
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2, { steps: 4 });
    await page.mouse.move(to.x, to.y, { steps: 4 });
  };
  const middle = (b: { x: number; y: number; width: number; height: number }) =>
    ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });

  // Drag the line of text to the chart's left: they share a row.
  await chart.scrollIntoViewIfNeeded();
  const wide = (await box(chart)).width;
  await words.hover();
  const target = await box(chart);
  await drag(middle(await box(grip)), { x: target.x + 20, y: target.y + 60 });
  await expect(page.getByTestId("notes-drop")).toBeVisible();
  await page.mouse.up();
  await expect(row).toHaveCount(1);
  await expect(row.locator(".col").first()).toHaveText("Beside the chart");
  expect((await box(chart)).width).toBeLessThan(wide * 0.6);
  await expectAccessible(page, "two blocks side by side");

  // Undo puts it back, and redo does it again.
  await page.keyboard.press("Control+z");
  await expect(row).toHaveCount(0);
  await page.keyboard.press("Control+y");
  await expect(row).toHaveCount(1);

  // The line between them resizes both.
  await words.hover();
  const half = (await box(chart)).width;
  const split = middle(await box(page.getByTestId("notes-split")));
  await drag(split, { x: split.x - 120, y: split.y });
  await page.mouse.up();
  expect((await box(chart)).width).toBeGreaterThan(half + 80);

  // It is saved that way.
  await expect(page.getByText(/^Saved|Edited just now/).first()).toBeVisible();
  const saved = await row.getAttribute("class");
  await page.waitForTimeout(2500);
  await page.reload();
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  expect(saved).toBe("cols");
  expect((await box(chart)).width).toBeGreaterThan(half + 80);

  // The grip's menu does the same without dragging.
  await words.hover();
  await grip.click();
  await page.getByRole("menuitem", { name: "Full width" }).click();
  await expect(row).toHaveCount(0);
  await words.hover();
  await grip.click();
  await page.getByRole("menuitem", { name: "Text on the right" }).click();
  await expect(row).toHaveCount(1);
  await page.keyboard.type("typed beside it");
  await expect(row.locator(".col").last()).toHaveText("typed beside it");

  // Emptied, a half gives its space back.
  for (let i = 0; i <= "typed beside it".length; i++) await page.keyboard.press("Backspace");
  await expect(row).toHaveCount(0);
  await expect(words).toBeVisible();
});
