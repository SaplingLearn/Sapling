/**
 * The notes page's one bar (owner, 2026-12-28): the back arrow, every tool and
 * the document's actions share a line, above the title and never over it.
 */
import { test, expect } from "./support/fixtures";
import { expectAccessible } from "./support/a11y";

test("the arrow, the tools and the actions are one row", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto("/library");
  const row = page
    .locator('[data-testid^="library-doc-"]:not([data-testid="library-doc-menu"])')
    .first();
  await expect(row).toBeVisible({ timeout: 30_000 });
  await row.dblclick();

  const editor = page.getByTestId("notes-editor");
  await expect(editor.locator(":scope > p").first()).toBeVisible({ timeout: 30_000 });
  const tools = page.getByTestId("notes-toolbar");
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;

  /** Left to right without touching, on one line, with the title below. */
  const inLine = async () => {
    const [back, bar, saved, done, title] = await Promise.all(
      ["notes-back", "notes-toolbar", "notes-save-state", "notes-finalize", "notes-title"].map(box),
    );
    return bar.height < 40
      && back.x + back.width <= bar.x && bar.x + bar.width <= saved.x && saved.x < done.x
      && Math.abs((bar.y + bar.height / 2) - (back.y + back.height / 2)) < 2
      && title.y > bar.y + bar.height;
  };

  // The narrowest common laptop with Clov open is the tightest it gets.
  await page.getByRole("button", { name: "Show Ask Clov" }).click();
  await expect.poll(inLine).toBe(true);
  await expect(tools.getByRole("button")).toHaveCount(17);
  await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveCount(0);
  await expectAccessible(page, "notes: the top bar beside Clov");

  await page.getByRole("button", { name: "Hide Ask Clov" }).click();
  await expect(page.getByRole("button", { name: "Show Ask Clov" })).toBeFocused();
  await expect(tools.getByText("Normal text")).toBeVisible();
  await expect.poll(inLine).toBe(true);
  await expect(tools.getByRole("button")).toHaveCount(17);

  // Left closed it opens closed, and the page does not start on its button.
  await page.reload();
  await expect(tools.getByText("Normal text")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: "Show Ask Clov" })).toBeVisible();
  await expect(page.locator("body")).toBeFocused();

  // The menus still open over the page.
  await editor.locator(":scope > p").last().click();
  await page.getByTestId("notes-insert").click();
  await page.getByRole("group", { name: "Insert" }).getByRole("button", { name: /Divider/ }).click();
  await expect(editor.locator("hr").last()).toBeVisible();

  // Finalizing takes the tools away and leaves the page where it was.
  const before = (await box("notes-title")).y;
  await page.getByTestId("notes-finalize").click();
  await expect(tools).toHaveCount(0);
  await expect(page.getByTestId("notes-share")).toBeVisible();
  expect(Math.abs((await box("notes-title")).y - before)).toBeLessThan(1);
  await expectAccessible(page, "notes: a finished note's top bar");
  await page.getByTestId("notes-finalize").click();
  await expect(tools).toBeVisible();

  // With less room than that the tools take a second line, not the title's.
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.getByRole("button", { name: "Show Ask Clov" }).click();
  await expect(page.getByRole("button", { name: "Hide Ask Clov" })).toBeFocused();
  await expect.poll(async () => {
    const [bar, title, done] = await Promise.all(["notes-toolbar", "notes-title", "notes-finalize"].map(box));
    return bar.height > 40 && title.y > bar.y + bar.height && bar.x + bar.width <= done.x;
  }).toBe(true);
});
