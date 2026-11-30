/**
 * Journey — the dashboard stage's concept card and search.
 *
 * Hovering a node peeks its card beside it (the head only); clicking opens
 * the same card in place (actions, history, Add concept, Delete) and the page
 * stays on the dashboard; Escape closes it. The bottom bar's search lists
 * matching concepts above the bar and opens one's card. `/dashboard?node=<id>`
 * (where a quiz from the card comes back) opens it.
 */
import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";

/** Where a node's dot is now (the graph may still be settling). */
async function centre(node: Locator): Promise<{ x: number; y: number }> {
  const b = (await node.locator("[data-testid='graph-node-circle']").boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** A drawn node in the open: below the greeting, left of the cards. */
async function openNode(page: Page): Promise<{ node: Locator; x: number; y: number }> {
  const hero = (await page.getByTestId("dashboard-stage-hero").boundingBox())!;
  const cardsLeft = (await page.getByTestId("dashboard-stage-panels").boundingBox())!.x;
  const nodes = page.locator("[data-testid='dashboard-stage'] [data-testid='graph-node']");
  for (let i = 0; i < (await nodes.count()); i++) {
    const node = nodes.nth(i);
    const b = await node.locator("[data-testid='graph-node-circle']").boundingBox();
    if (!b || b.y < hero.y + hero.height + 12 || b.x + b.width > cardsLeft - 340) continue;
    return { node, x: b.x + b.width / 2, y: b.y + b.height / 2 };
  }
  throw new Error("no node clear of the greeting and the cards");
}

test("desktop: hover peeks a node's card, a click opens it in place, search finds one", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/dashboard");
  await expect(page.locator("[data-testid='graph-node']").first()).toBeVisible();

  const { node } = await openNode(page);
  const name = (await node.locator("text").first().textContent())?.trim();

  // Hover: the card's head only, beside the node.
  let { x, y } = await centre(node);
  await page.mouse.move(x, y);
  const card = page.getByTestId("stage-concept-card");
  await expect(card).toHaveAttribute("data-card-state", "peek");
  // The graph's label may be shortened ("Variables and Typ…"); the card says it all.
  if (name) await expect(card.locator("h3")).toHaveText(new RegExp(`^${name.replace(/…$/, "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`));
  const cardBox = (await card.boundingBox())!;
  expect(cardBox.x, "the card sits beside its node").toBeGreaterThan(x);
  expect(Math.abs(cardBox.y - y), "level with it").toBeLessThan(60);
  // The rest is folded away (no height) until it opens.
  await expect.poll(async () => (await page.getByTestId("stage-concept-card-more").boundingBox())?.height ?? 0).toBeLessThan(1);

  // Click: the same card opens in place.
  ({ x, y } = await centre(node));
  await page.mouse.move(x, y);
  await page.mouse.click(x, y);
  await expect(card).toHaveAttribute("data-card-state", "open");
  await expect(card.getByRole("button", { name: /Learn this/ })).toBeVisible();
  await expect(card.getByRole("button", { name: /Quick quiz/ })).toBeVisible();
  await expect.poll(async () => (await page.getByTestId("stage-concept-card-more").boundingBox())?.height ?? 0).toBeGreaterThan(60);
  expect(Math.abs((await card.boundingBox())!.y - cardBox.y), "its head stays put").toBeLessThanOrEqual(2);
  await expect(page).toHaveURL(/\/dashboard$/);

  // Escape closes it back to the peek (the pointer is still on the node);
  // moving off the node clears that too.
  await page.keyboard.press("Escape");
  await expect(card).toHaveAttribute("data-card-state", "peek");
  await page.mouse.move(5, 5);
  await expect(card).toHaveCount(0);

  // Search: from the bar, a concept's card.
  await page.getByTestId("stage-search-toggle").click();
  await page.getByTestId("stage-search-input").fill("a");
  const first = page.getByTestId("stage-search-results").getByRole("button").first();
  const conceptId = (await first.getAttribute("data-testid"))!.replace("stage-search-result-", "");
  const picked = (await first.locator("span").nth(1).textContent())!.trim();
  await first.click();
  await expect(card).toHaveAttribute("data-card-state", "open");
  await expect(card.getByRole("heading", { name: picked })).toBeVisible();
  await expect(page.getByTestId("stage-search-results")).toHaveCount(0);

  // Where a quiz from the card comes back: the card open again.
  await page.goto(`/dashboard?node=${encodeURIComponent(conceptId)}`);
  await expect(page.getByTestId("stage-concept-card").getByRole("heading", { name: picked })).toBeVisible();
});

/** Mirrors LAYOUT_STORAGE_KEY in frontend/src/lib/useLayoutPref.ts. */
const LAYOUT_KEY = "sapling_layout";

for (const { name, width, height, layout } of [
  { name: "top-nav layout", width: 1440, height: 900, layout: "topnav" },
  { name: "phone", width: 390, height: 844, layout: "sidebar" },
]) {
  test(`${name}: the graph card opens a concept's card too, and ?node= opens one`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.addInitScript(([key, value]) => window.localStorage.setItem(key, value), [LAYOUT_KEY, layout] as const);
    await page.goto("/dashboard");
    const nodes = page.locator("[data-testid='dashboard-graph'] [data-testid='graph-node']");
    await expect(nodes.first()).toBeVisible({ timeout: 30_000 });
    // No stage here: the graph card is the graph.
    await expect(page.getByTestId("dashboard-stage")).toHaveCount(0);

    // A tap (a phone has no hover) opens the node's card, and the page stays.
    const id = await nodes.first().getAttribute("data-node-id");
    await nodes.first().locator("[data-testid='graph-node-circle']").dispatchEvent("click");
    const card = page.getByTestId("stage-concept-card");
    await expect(card).toHaveAttribute("data-card-state", "open");
    await expect(card.getByRole("button", { name: /Learn this/ })).toBeVisible();
    await expect(page).toHaveURL(/\/dashboard$/);
    const box = (await card.boundingBox())!;
    expect(box.x, "the card stays on screen").toBeGreaterThanOrEqual(0);
    expect(box.x + box.width, "the card stays on screen").toBeLessThanOrEqual(width);
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);

    // Where a quiz from the card comes back to.
    await page.goto(`/dashboard?node=${id}`);
    await expect(page.getByTestId("stage-concept-card")).toHaveAttribute("data-card-state", "open", { timeout: 30_000 });
  });
}
