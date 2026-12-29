/**
 * Journey: a chart is labelled and coloured by clicking on it.
 *
 * `src/components/notes/ChartCard.test.tsx` covers what each part's card holds.
 * This is what jsdom cannot show: a real press on a bar (a click opens its card,
 * a pull changes its value), Ctrl+Z after it, and all of it coming back from a
 * save. Four kinds are drawn, so each is also scanned for WCAG AA.
 *
 * Selectors: the `library-*` / `notes-*` testids (docs/frontend-testids.md).
 */
import { expectAccessible } from "./support/a11y";
import { expect, test } from "./support/fixtures";

test("a chart is labelled and coloured by clicking on it", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/library");
  const row = page
    .locator('[data-testid^="library-doc-"]:not([data-testid="library-doc-menu"])')
    .first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.dblclick();

  const editor = page.getByTestId("notes-editor");
  await expect(editor.locator(":scope > p").first()).toBeVisible({ timeout: 30_000 });
  await editor.locator(":scope > p").last().click();
  await page.getByTestId("notes-insert").click();
  await page.getByRole("group", { name: "Insert" }).getByRole("button", { name: "Bar", exact: true }).click();

  const chart = editor.locator(".gx");
  const part = (key: string) => chart.locator(`[data-key="${key}"]`);
  const card = page.getByRole("dialog");
  const blue = "var(--c-sky)";

  // Too short a window for the whole note, so that there is something to scroll.
  await page.setViewportSize({ width: 1280, height: 560 });
  await chart.evaluate(e => e.scrollIntoView({ block: "end" }));
  await part("row-1").click();
  await card.getByRole("textbox", { name: "Label" }).fill("Tuesday");
  await card.getByRole("button", { name: "Blue" }).click();
  await expect(part("row-1")).toHaveAttribute("fill", blue);
  await expectAccessible(page, "a bar's card");
  // The card goes with its bar when the page is scrolled.
  const gap = async () => (await card.boundingBox())!.y - (await part("row-1").boundingBox())!.y;
  const [apart, top] = [await gap(), (await part("row-1").boundingBox())!.y];
  await chart.locator(".g-done").hover();
  await page.mouse.wheel(0, -60);
  await expect.poll(async () => (await part("row-1").boundingBox())!.y).toBeGreaterThan(top + 20);
  await expect.poll(async () => Math.abs((await gap()) - apart)).toBeLessThan(2);
  await page.keyboard.press("Escape");
  await expect(card).toHaveCount(0);

  // And, like the rest of the page, under the toolbar.
  const layers = await page.getByTestId("notes-toolbar").evaluate(e => {
    const { left, top, width, height } = e.getBoundingClientRect();
    return e.contains(document.elementFromPoint(left + width / 2, top + height / 2));
  });
  expect(layers).toBe(true);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.keyboard.press("Control+z");
  await expect(part("row-1")).not.toHaveAttribute("fill", blue);
  await page.keyboard.press("Control+y");
  await expect(part("row-1")).toHaveAttribute("fill", blue);

  await part("y").click();
  await card.getByRole("textbox", { name: "Vertical axis" }).fill("Hours");
  await page.keyboard.press("Enter");
  await expect(part("y")).toHaveText("Hours");

  const value = chart.getByRole("textbox", { name: "Value" }).first();
  const before = await value.inputValue();
  const bar = (await part("row-0").boundingBox())!;
  await page.mouse.move(bar.x + 9, bar.y + 9);
  await page.mouse.down();
  await page.mouse.move(bar.x + 9, bar.y - 30, { steps: 5 });
  await page.mouse.up();
  await expect(value).not.toHaveValue(before);
  await expect(card).toHaveCount(0);

  for (const kind of ["Line", "Scatter", "Pie", "Bar"]) {
    await chart.getByRole("button", { name: kind, exact: true }).click();
    await expectAccessible(page, `a ${kind.toLowerCase()} chart`);
  }

  // The last change waits for its own save.
  const saved = page.waitForResponse(r =>
    r.request().method() === "PUT" && r.url().includes("/notes") && (r.request().postData() ?? "").includes("Study time"));
  await part("title").click();
  await card.getByRole("textbox", { name: "Chart title" }).fill("Study time");
  await page.keyboard.press("Enter");
  expect((await saved).ok()).toBe(true);
  await page.reload();
  await expect(part("row-1")).toHaveAttribute("fill", blue, { timeout: 30_000 });
  await expect(part("row-1")).toHaveAttribute("aria-label", /Tuesday/);
  await expect(part("y")).toHaveText("Hours");
});
