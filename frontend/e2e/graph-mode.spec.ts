/**
 * Journey — the dashboard ↔ Graph Mode hand-off
 * (docs/design/graph-mode-spec.html, "The transition" and section 11).
 *
 * The student opens a concept's card on the dashboard, crosses into Graph
 * Mode on the bottom bar, and the same card is open on the map. From there:
 * Route here, What-if, and a Key filter. Exit lands back on the dashboard
 * with that concept's card open again.
 *
 * The colour mode is shared through `GRAPH_COLOR_STORAGE_KEY`
 * ("sapling.kg.colors" — e2e cannot import from src/, so the literal is
 * mirrored here by the convention in KnowledgeGraph.tsx), so flipping the
 * dashboard's key to mastery colours carries onto the map.
 *
 * `graph_mode` is off by default, so every test here switches it on for
 * everyone first; the fixtures reset the DB before each test, which drops
 * that row again.
 */
import type { Browser, Locator, Page } from "@playwright/test";

import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { FRONTEND_URL } from "./support/stack";

const USER_ADMIN = "rich-user-admin"; // seeded with the admin role
/** `lib/graph/colorMode.ts::GRAPH_COLOR_STORAGE_KEY`. */
const COLOR_KEY = "sapling.kg.colors";
/** `lib/graph/nodeStyle.ts::MASTERY_PALETTE`, concepts only. */
const MASTERY_FILLS = ["#A3B06D", "#FCC98A", "#EF908F", "#DECDC1"];

/** The words the key shows per stage (`lib/graphMode/status.ts::STAGES`).
 *  Only the first four ever wear a tile on the map. */
const STAGE_LABEL: Record<string, string> = {
  review: "Struggling",
  fading: "Fading",
  growing: "Growing",
  ready: "Ready",
};

/** Turns `graph_mode` on for everyone, through the API the /admin tab uses. */
async function enableGraphMode(browser: Browser): Promise<void> {
  const ctx = await browser.newContext({ storageState: await mintStorageState(USER_ADMIN, "Ada Admin") });
  const res = await ctx.request.patch(`${FRONTEND_URL}/api/admin/flags/graph_mode`, {
    data: { default_variant: "on", rollout_percent: 0, rollout_variant: null },
  });
  expect(res.ok(), "graph_mode switched on").toBeTruthy();
  await ctx.close();
}

/** Course roots are synthetic (`services/graph_service.py`); only concepts
 *  carry a card worth handing over. */
const isConcept = (id: string | null) => !!id && !id.startsWith("subject_root__");

/** A drawn concept clear of the greeting and the cards' column. */
async function dashboardConcept(page: Page): Promise<Locator> {
  const hero = (await page.getByTestId("dashboard-stage-hero").boundingBox())!;
  const cardsLeft = (await page.getByTestId("dashboard-stage-panels").boundingBox())!.x;
  const nodes = page.locator("[data-testid='dashboard-stage'] [data-testid='graph-node']");
  for (let i = 0; i < (await nodes.count()); i++) {
    const node = nodes.nth(i);
    if (!isConcept(await node.getAttribute("data-node-id"))) continue;
    const b = await node.locator("[data-testid='graph-node-circle']").boundingBox();
    if (!b || b.y < hero.y + hero.height + 12 || b.x + b.width > cardsLeft - 340) continue;
    return node;
  }
  throw new Error("no concept clear of the greeting and the cards");
}

/** The dot, not the group: a node's box includes its label, which takes no
 *  pointer events and would swallow a centre click. */
const dot = (node: Locator) => node.locator("[data-testid='graph-node-circle']");

/** A concept on the map, by id. */
function mapNode(page: Page, id: string): Locator {
  return page.locator(`[data-testid='graph-mode-canvas'] [data-node-id='${id}']`);
}

test("dashboard → Graph Mode carries the open card, the tools work, Exit brings it back", async ({ browser, page }) => {
  await enableGraphMode(browser);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FRONTEND_URL}/dashboard`);
  await expect(page.locator("[data-testid='graph-node']").first()).toBeVisible();

  // ── 1. Open a card on the dashboard, then cross over ─────────────────────
  const node = await dashboardConcept(page);
  const id = (await node.getAttribute("data-node-id"))!;
  await dot(node).click();
  const dashCard = page.getByTestId("stage-concept-card");
  await expect(dashCard).toHaveAttribute("data-card-state", "open");
  const conceptName = (await dashCard.locator("h3").textContent())!.trim();

  // The link carries the open card (and would carry the term and the search).
  const link = page.getByTestId("dashboard-graph-mode");
  await expect(link).toHaveAttribute("href", new RegExp(`^/dashboard/graph\\?node=${encodeURIComponent(id)}`));
  await link.click();

  await expect(page).toHaveURL(new RegExp(`/dashboard/graph\\?node=${encodeURIComponent(id)}`));
  const canvas = page.getByTestId("graph-mode-canvas");
  await expect(canvas).toBeVisible();
  // The same card is open on the map, on the same concept.
  const mapCard = page.getByTestId("stage-concept-card");
  await expect(mapCard).toHaveAttribute("data-card-state", "open");
  await expect(mapCard.locator("h3")).toHaveText(conceptName);

  // ── 2. Route here ────────────────────────────────────────────────────────
  // Only a concept with something unmastered under it offers a route, so
  // look for one rather than assuming the seed's shape.
  const concepts = canvas.locator("[data-node-id][role='button']");
  let routed: string | null = null;
  for (let i = 0; i < (await concepts.count()) && !routed; i++) {
    const candidate = concepts.nth(i);
    await dot(candidate).click();
    await expect(mapCard).toHaveAttribute("data-card-state", "open");
    if (await mapCard.getByRole("button", { name: "Route here" }).count()) {
      routed = (await candidate.getAttribute("data-node-id"))!;
      await mapCard.getByRole("button", { name: "Route here" }).click();
    }
  }
  expect(routed, "a concept with a route to it").not.toBeNull();
  // Choosing a map tool closes the card so the map shows the route.
  await expect(page.getByTestId("stage-concept-card")).toHaveCount(0);
  const routeCard = page.getByTestId("graph-mode-route-card");
  await expect(routeCard).toContainText(/\d+ stops? · about/);
  await routeCard.getByRole("button", { name: "Clear" }).click();
  await expect(routeCard).toHaveCount(0);

  // ── 3. What-if ───────────────────────────────────────────────────────────
  await page.getByRole("button", { name: "What if" }).click();
  const whatIf = page.getByTestId("graph-mode-whatif-card");
  await expect(whatIf).toContainText("Click any concept to pretend");
  await dot(mapNode(page, routed!)).click();
  await expect(whatIf).toContainText("1 pretended");
  await whatIf.getByRole("button", { name: "Done" }).click();
  await expect(whatIf).toHaveCount(0);

  // ── 4. Key filter ────────────────────────────────────────────────────────
  // Pick a status the map is actually wearing, so the filter has something
  // to light up whatever the seed holds.
  const tiles = page.getByTestId("graph-mode-status-tile");
  await expect(tiles.first()).toBeAttached();
  const stage = (await tiles.first().getAttribute("data-stage"))!;
  const label = STAGE_LABEL[stage] ?? stage;
  const key = page.getByRole("region", { name: "Key" });
  const stageButton = key.getByRole("button").filter({ hasText: label }).first();
  await stageButton.click();
  await expect(stageButton).toHaveAttribute("aria-pressed", "true");
  // Only that status is left on the map, and Clov names it.
  await expect(page.getByTestId("graph-mode-clov-text")).toContainText(label);
  for (const tile of await tiles.all()) expect(await tile.getAttribute("data-stage")).toBe(stage);
  await stageButton.click();
  await expect(stageButton).toHaveAttribute("aria-pressed", "false");

  // ── 5. Exit, with the concept the student ended on ───────────────────────
  // Every tool clears the selection when it ends, so open a card again: that
  // is the concept Exit must hand back to the dashboard.
  await dot(mapNode(page, routed!)).click();
  await expect(mapCard).toHaveAttribute("data-card-state", "open");
  const exit = page.getByTestId("graph-mode-exit");
  await expect(exit).toHaveAttribute("href", `/dashboard?node=${encodeURIComponent(routed!)}`);
  await exit.click();

  await expect(page).toHaveURL(new RegExp(`/dashboard\\?node=${encodeURIComponent(routed!)}`));
  await expect(page.getByTestId("stage-concept-card")).toHaveAttribute("data-card-state", "open");
  // The dashboard is its own design again: its bar, its panels, no map.
  await expect(page.getByTestId("dashboard-stage-bar")).toBeVisible();
  await expect(page.getByTestId("dashboard-stage-panels")).toBeVisible();
  await expect(page.getByTestId("graph-mode-canvas")).toHaveCount(0);
});

test("the dashboard's mastery colours carry onto the map, course roots keeping their own", async ({ browser, page }) => {
  await enableGraphMode(browser);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FRONTEND_URL}/dashboard`);
  await expect(page.locator("[data-testid='graph-node']").first()).toBeVisible();

  // Flip the dashboard's key to mastery colours; it is stored for every graph.
  const dashKey = page.getByTestId("dashboard-stage-key");
  await dashKey.click();
  await expect(dashKey).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate((k) => window.localStorage.getItem(k), COLOR_KEY)).toBe("mastery");

  await page.getByTestId("dashboard-graph-mode").click();
  const canvas = page.getByTestId("graph-mode-canvas");
  await expect(canvas).toBeVisible();
  // The map reads the same stored choice; nothing rides in the URL for it.
  await expect(canvas).toHaveAttribute("data-color-mode", "mastery");
  expect(page.url()).not.toContain("color");

  // A concept wears its tier's colour, fully opaque (the hue carries the
  // tier); a course root keeps its own course colour, as on the dashboard.
  const concept = dot(canvas.locator("[data-node-id][role='button']").first());
  expect(MASTERY_FILLS, "a concept takes its tier's colour").toContain(await concept.getAttribute("fill"));
  await expect(concept).toHaveAttribute("fill-opacity", "1");

  const root = dot(canvas.locator("[data-node-id]:not([role='button'])").first());
  expect(MASTERY_FILLS, "a course root keeps its course colour").not.toContain(await root.getAttribute("fill"));
});
