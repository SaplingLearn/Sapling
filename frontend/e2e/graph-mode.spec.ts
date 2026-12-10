/**
 * Journeys — Graph Mode (docs/design/graph-mode-spec.html, section 11).
 *
 *  1. The dashboard hands its open card to Graph Mode; the lenses, Route
 *     here, What if → Plan these, the Key, Clov and Exit all work from there.
 *  2. The dashboard's mastery colours carry onto the map.
 *  3. The four panels and the toolbar keep their size and their corner at
 *     every screen size the spec lists.
 *  4. The transition, one frame at a time: with the stage's test clock held,
 *     Graph Mode's first frame has every concept where the dashboard drew it;
 *     stepped to the end the map is its own; Exit steps back to the dashboard.
 *  5. Reduced motion and a direct link cross with a fade: nothing travels.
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

import { queryRaw } from "./support/db";
import { expect, test } from "./support/fixtures";
import { mintStorageState } from "./support/session";
import { FRONTEND_URL, USER_ACTIVE } from "./support/stack";

const USER_ADMIN = "rich-user-admin"; // seeded with the admin role
/** `lib/graph/colorMode.ts::GRAPH_COLOR_STORAGE_KEY`. */
const COLOR_KEY = "sapling.kg.colors";
/** `lib/graph/nodeStyle.ts::MASTERY_PALETTE`, concepts only. */
const MASTERY_FILLS = ["#A3B06D", "#FCC98A", "#EF908F", "#DECDC1"];
/** Must match backend/agents/function_handlers_e2e.py::E2E_LOOP_TUTOR_REPLY
 *  (learn-loop.spec.ts holds the same constant). */
const LOOP_TUTOR_REPLY =
  "Key idea: [e2e-function-model] A recursive function needs a base case it is guaranteed to reach.\n\n" +
  "Try writing the base case for factorial before anything else.\n\n" +
  "Which input should stop the recursion?";
/** Clov is a chat on the loop tutor: its fixed reply's first paragraph. */
const TUTOR_REPLY = LOOP_TUTOR_REPLY.split("\n\n")[0];

/** What the journeys read off `GET /api/graph-mode/{user}/map`. */
type MapNode = { id: string; concept_name: string; course_id: string; is_subject_root?: boolean; stage?: string; tools?: string[]; ready?: boolean };
type MapPayload = { nodes: MapNode[]; courses: { course_id: string; term: string }[]; lenses: { ready: { ids: string[] } } };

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

/** A node on the map, by id. */
const mapNode = (page: Page, id: string) => page.locator(`[data-testid='graph-mode-canvas'] [data-testid='graph-node'][data-node-id='${id}']`);

/** The server's answer for the map the page is about to draw. */
async function readMap(page: Page): Promise<MapPayload> {
  const res = await page.request.get(`${FRONTEND_URL}/api/graph-mode/${USER_ACTIVE}/map`);
  expect(res.ok(), "the map read answers").toBeTruthy();
  return (await res.json()) as MapPayload;
}

/** Sign-in, flag, dashboard drawn. */
async function openDashboard(browser: Browser, page: Page, size = { width: 1440, height: 900 }): Promise<void> {
  await enableGraphMode(browser);
  await page.setViewportSize(size);
  await page.goto(`${FRONTEND_URL}/dashboard`);
  await expect(page.locator("[data-testid='graph-node']").first()).toBeVisible();
}

/** Graph Mode, arrived and at rest: its panels are in. */
async function mapAtRest(page: Page): Promise<void> {
  await expect(page.getByTestId("graph-mode-canvas")).toBeVisible();
  await expect(page.getByTestId("graph-mode-lenses")).toBeVisible();
  await expect(page.getByTestId("graph-mode-morph").locator("svg")).toHaveCount(0);
}

/** Find a concept through the toolbar's search: it flies there and opens its card. */
async function findConcept(page: Page, name: string): Promise<void> {
  await page.getByTestId("graph-mode-search-open").click();
  await page.getByTestId("graph-mode-search").fill(name);
  await page.getByTestId("graph-mode-search").press("Enter");
}

/** Click a concept on the map itself. The panels float over the map's
 *  corners, so they are put away for the click (the toolbar's own button). */
async function clickOnMap(page: Page, id: string): Promise<void> {
  const panels = page.getByTestId("graph-mode-panels-toggle");
  await panels.click();
  await expect(panels).toHaveAttribute("aria-pressed", "true");
  await mapNode(page, id).getByTestId("graph-mode-node").click();
  await panels.click();
  await expect(panels).toHaveAttribute("aria-pressed", "false");
}

test("dashboard → Graph Mode: the open card, the lenses, the tools, Clov, and Exit", async ({ browser, page }) => {
  await openDashboard(browser, page);
  const map = await readMap(page);
  const concepts = map.nodes.filter((n) => !n.is_subject_root);
  const named = (id: string) => concepts.find((n) => n.id === id)!;

  // An exam on the calendar, so By exam day has something to rank: added the
  // way the gradebook adds one.
  const due = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
  const course = map.courses.find((c) => c.course_id === concepts[0].course_id)!;
  const made = await page.request.post(`${FRONTEND_URL}/api/gradebook/assignments`, {
    data: { user_id: USER_ACTIVE, course_id: course.course_id, semester: course.term, title: "Journey Midterm", due_date: due, assignment_type: "exam" },
  });
  expect(made.ok(), "an upcoming exam was added").toBeTruthy();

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
  await mapAtRest(page);

  // The same card is open on the map, on the same concept.
  const mapCard = page.getByTestId("stage-concept-card");
  await expect(mapCard).toHaveAttribute("data-card-state", "open");
  await expect(mapCard.locator("h3")).toHaveText(conceptName);

  // Ready now is the lens it opens on. The lasso is behind its own flag.
  const result = page.getByTestId("graph-mode-lens-result");
  await expect(page.getByTestId("graph-mode-lens-ready")).toHaveAttribute("aria-pressed", "true");
  await expect(result).toHaveAttribute("aria-label", "Ready now");
  await expect(page.getByTestId("graph-mode-whatif")).toBeVisible();
  await expect(page.getByTestId("graph-mode-lasso-toggle")).toHaveCount(0);

  // ── 2. By exam day, then Bridges ─────────────────────────────────────────
  await page.getByTestId("graph-mode-lens-exam").click();
  await expect(result).toHaveAttribute("aria-label", "By exam day");
  // The one exam is the picked one (chips appear only with two or more),
  // and Clov speaks about it by name.
  await expect(result).toContainText("in 10 days");
  await expect(page.getByTestId("graph-mode-clov-text")).toContainText("Journey Midterm");
  await page.getByTestId("graph-mode-lens-bridges").click();
  await expect(result).toHaveAttribute("aria-label", "Bridges");
  // Bridges are found by a queued job; with none stored the lens says so.
  await expect(result.getByTestId("graph-mode-bridge-row").or(result.getByText("None found yet.")).first()).toBeVisible();

  // ── 3. A concept's card → Route here → the route bar ─────────────────────
  const routed = concepts.find((n) => n.tools?.includes("route"));
  expect(routed, "a concept with a route to it").toBeTruthy();
  await findConcept(page, routed!.concept_name);
  await expect(mapCard.locator("h3")).toHaveText(routed!.concept_name);
  await page.getByTestId("graph-mode-card-tool-route").click();
  // Choosing a map tool closes the card so the map shows the route.
  await expect(page.getByTestId("stage-concept-card")).toHaveCount(0);
  const routeBar = page.getByTestId("graph-mode-route-card");
  await expect(routeBar).toContainText(`Route to ${routed!.concept_name}`);
  await expect(routeBar).toContainText(/\d+ stops? · ~\d/);
  await expect(page.getByTestId("graph-mode-route-pin").first()).toBeAttached();
  await page.getByTestId("graph-mode-route-clear").click();
  await expect(routeBar).toHaveCount(0);

  // ── 4. What if → Plan these → a stored plan item → "In your plan" ────────
  const planned = named(map.lenses.ready.ids[0]);
  await page.getByTestId("graph-mode-whatif").click();
  const whatIf = page.getByTestId("graph-mode-whatif-card");
  await expect(whatIf).toContainText("Pretend. Nothing is saved.");
  await clickOnMap(page, planned.id);
  await expect(page.locator(`[data-testid='graph-mode-whatif-take-back'][data-node-id='${planned.id}']`)).toBeVisible();
  // The pretended concept grows: its ring and motes play (U17).
  const growing = mapNode(page, planned.id);
  await expect(growing).toHaveAttribute("data-motion", "grow");
  expect(await growing.locator("div").evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el).animationName))].filter((n) => n !== "none").sort()))
    .toEqual(["gm-ring", "gm-rise"]);
  await page.getByTestId("graph-mode-whatif-plan").click();
  await expect(page.getByTestId("graph-mode-toast")).toBeVisible();
  await expect
    .poll(async () => (await queryRaw("SELECT node_id, source FROM study_plan_items WHERE user_id = $1", [USER_ACTIVE])).map((r) => `${r.node_id}:${r.source}`))
    .toEqual([`${planned.id}:what_if`]);
  // Planning ends the pretending; Ready now then lists the concept as planned.
  await expect(whatIf).toHaveCount(0);
  const readyNow = page.getByTestId("graph-mode-lens-ready");
  if ((await readyNow.getAttribute("aria-pressed")) !== "true") await readyNow.click();
  await expect(result).toHaveAttribute("aria-label", "Ready now");
  await expect(result).toContainText("In your plan");

  // ── 5. The Key lights one status ─────────────────────────────────────────
  await page.getByTestId("graph-mode-map-tab-key").click();
  // Fading when the map has one; else the first status it is wearing.
  const fading = page.getByTestId("graph-mode-key-fading");
  const stageButton = (await fading.isEnabled()) ? fading : page.locator("[data-testid^='graph-mode-key-']:enabled").first();
  await stageButton.click();
  await expect(stageButton).toHaveAttribute("aria-pressed", "true");
  // That status stays lit; a concept wearing any other dims with its tile.
  const tiles = page.getByTestId("graph-mode-status-tile");
  await expect(tiles.first()).toBeAttached();
  const worn = await tiles.evaluateAll((els) => els.map((el) => ({ id: el.getAttribute("data-node-id")!, stage: el.getAttribute("data-stage")! })));
  const stage = (await stageButton.getAttribute("data-testid"))!.replace("graph-mode-key-", "");
  expect(worn.some((t) => t.stage === stage), `a tile for ${stage}`).toBeTruthy();
  for (const t of worn) await expect(mapNode(page, t.id)).toHaveCSS("opacity", t.stage === stage ? "1" : "0.13");
  await stageButton.click();
  await expect(stageButton).toHaveAttribute("aria-pressed", "false");

  // ── 6. Ask Clov: the tutor's reply streams in ────────────────────────────
  const ask = page.getByTestId("graph-mode-clov-input");
  await ask.fill("What should I study first?");
  await ask.press("Enter");
  await expect(page.getByTestId("graph-mode-clov-live")).toContainText(TUTOR_REPLY, { timeout: 30_000 });

  // ── 7. Exit, with the concept the student ended on ───────────────────────
  await findConcept(page, routed!.concept_name);
  await expect(mapCard).toHaveAttribute("data-card-state", "open");
  const exit = page.getByTestId("graph-mode-exit");
  await expect(exit).toHaveAttribute("href", new RegExp(`^/dashboard\\?node=${encodeURIComponent(routed!.id)}`));
  await exit.click();

  await expect(page).toHaveURL(new RegExp(`/dashboard\\?node=${encodeURIComponent(routed!.id)}`));
  await expect(page.getByTestId("stage-concept-card")).toHaveAttribute("data-card-state", "open");
  // The dashboard is its own design again: its bar, its panels, no map.
  await expect(page.getByTestId("dashboard-stage-bar")).toBeVisible();
  await expect(page.getByTestId("dashboard-stage-panels")).toBeVisible();
  await expect(page.getByTestId("graph-mode-canvas")).toHaveCount(0);
});

test("the dashboard's mastery colours carry onto the map, course roots keeping their own", async ({ browser, page }) => {
  await openDashboard(browser, page);

  // Flip the dashboard's key to mastery colours; it is stored for every graph.
  const dashKey = page.getByTestId("dashboard-stage-key");
  await dashKey.click();
  await expect(dashKey).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate((k) => window.localStorage.getItem(k), COLOR_KEY)).toBe("mastery");

  await page.getByTestId("dashboard-graph-mode").click();
  await mapAtRest(page);
  // The map reads the same stored choice; nothing rides in the URL for it.
  await expect(page.locator("[data-color-mode]")).toHaveAttribute("data-color-mode", "mastery");
  expect(page.url()).not.toContain("color");
  // The toolbar's switch and the legend say so too.
  await expect(page.getByTestId("graph-mode-color-mastery")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByTestId("graph-mode-legend")).toContainText("Proficient");

  // A concept wears its tier's colour; a course root keeps its own course
  // colour, as on the dashboard.
  const fillOf = (node: Locator) => dot(node).evaluate((el) => {
    const [r, g, b] = getComputedStyle(el).fill.match(/\d+/g)!.map(Number);
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
  });
  const canvas = page.getByTestId("graph-mode-canvas");
  expect(MASTERY_FILLS, "a concept takes its tier's colour").toContain(await fillOf(canvas.locator("[data-testid='graph-node']:not([data-hub])").first()));
  expect(MASTERY_FILLS, "a course root keeps its course colour").not.toContain(await fillOf(canvas.locator("[data-testid='graph-node'][data-hub]").first()));
});

/** The four panels and the toolbar, and the window corner each hangs from. */
const PANELS = [
  { name: "lenses", sel: "[data-testid='graph-mode-lenses']", edges: ["left", "top"] },
  { name: "lens result", sel: "[data-testid='graph-mode-lens-result']", edges: ["right", "top"] },
  { name: "map", sel: "[data-testid='graph-mode-map-panel']", edges: ["left", "bottom"] },
  { name: "Clov", sel: "[data-testid='graph-mode-clov']", edges: ["right", "bottom"] },
  { name: "toolbar", sel: "[data-testid='graph-mode-toolbar']", edges: ["bottom"] },
] as const;
const SIZES = [[1280, 720], [1366, 768], [1440, 900], [1536, 864], [1920, 1080], [2560, 1440]] as const;
type Rect = { x: number; y: number; w: number; h: number };

/** Each panel's box, laid flat: the cockpit's lean is taken off first, so the
 *  numbers are the layout's own and not a frame of the tilt. */
async function panelBoxes(page: Page): Promise<Record<string, Rect>> {
  return page.evaluate((panels) => {
    const out: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const p of panels) {
      const el = document.querySelector<HTMLElement>(p.sel)!;
      let x = 0;
      let y = 0;
      for (let at: HTMLElement | null = el; at; at = at.offsetParent as HTMLElement | null) {
        x += at.offsetLeft;
        y += at.offsetTop;
      }
      out[p.name] = { x, y, w: el.offsetWidth, h: el.offsetHeight };
    }
    return out;
  }, PANELS.map((p) => ({ name: p.name, sel: p.sel })));
}

test("the panels keep their size and their corner at every screen size", async ({ browser, page }) => {
  test.setTimeout(120_000);
  await openDashboard(browser, page);
  let base: Record<string, Rect> | null = null;
  for (const [w, h] of [[1440, 900], ...SIZES.filter(([sw]) => sw !== 1440)] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto(`${FRONTEND_URL}/dashboard/graph`);
    await mapAtRest(page);
    await expect(page.getByTestId("graph-mode-clov")).toBeVisible();
    const boxes = await panelBoxes(page);
    base ??= boxes;
    for (const p of PANELS) {
      const b = boxes[p.name];
      const at = `${p.name} at ${w}x${h}`;
      // The same size as at 1440×900. The lens result is the one panel that
      // may be shorter: on a short window it stops above Clov and scrolls.
      expect(Math.abs(b.w - base[p.name].w), `${at}: width`).toBeLessThanOrEqual(1);
      if (p.name === "lens result") expect(b.h, `${at}: height`).toBeLessThanOrEqual(base[p.name].h + 1);
      else expect(Math.abs(b.h - base[p.name].h), `${at}: height`).toBeLessThanOrEqual(1);
      // 20px from its own edges of the window (the toolbar 18px off the bottom, centred).
      const gap = { left: b.x, top: b.y, right: w - (b.x + b.w), bottom: h - (b.y + b.h) };
      for (const edge of p.edges) expect(Math.abs(gap[edge] - (p.name === "toolbar" ? 18 : 20)), `${at}: ${edge} gap`).toBeLessThanOrEqual(1);
      if (p.name === "toolbar") expect(Math.abs(b.x + b.w / 2 - w / 2), `${at}: centred`).toBeLessThanOrEqual(1);
    }
    // No panel sits on another.
    for (let i = 0; i < PANELS.length; i++) {
      for (let j = i + 1; j < PANELS.length; j++) {
        const a = boxes[PANELS[i].name];
        const b = boxes[PANELS[j].name];
        const apart = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
        expect(apart, `${PANELS[i].name} and ${PANELS[j].name} overlap at ${w}x${h}`).toBeTruthy();
      }
    }
  }
});

type Centres = Record<string, { x: number; y: number }>;

/** Where the dashboard draws each node: the centre of its dot. */
const dashboardCentres = (page: Page): Promise<Centres> =>
  page.evaluate(() => {
    const out: Record<string, { x: number; y: number }> = {};
    for (const node of document.querySelectorAll("[data-testid='dashboard-stage'] [data-testid='graph-node']")) {
      const b = node.querySelector("[data-testid='graph-node-circle']")!.getBoundingClientRect();
      out[node.getAttribute("data-node-id")!] = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
    }
    return out;
  });

/** Where Graph Mode draws each node this frame: a node is a point (a box of
 *  no size) that its dot, tile and label hang from. */
const mapCentres = (page: Page): Promise<Centres> =>
  page.evaluate(() => {
    const out: Record<string, { x: number; y: number }> = {};
    for (const node of document.querySelectorAll("[data-testid='graph-mode-canvas'] [data-testid='graph-node']")) {
      const b = node.getBoundingClientRect();
      out[node.getAttribute("data-node-id")!] = { x: b.x, y: b.y };
    }
    return out;
  });

/** The furthest any node drawn in both is from where it was. */
function furthest(a: Centres, b: Centres): number {
  const shared = Object.keys(a).filter((id) => b[id]);
  if (!shared.length) return Infinity;
  return Math.max(...shared.map((id) => Math.hypot(a[id].x - b[id].x, a[id].y - b[id].y)));
}

/** The stage's test clock (`components/graphMode/useStage.ts`, test builds only). */
const holdClock = (page: Page) => page.evaluate(() => {
  (window as unknown as { __graphModeClock: object }).__graphModeClock = { hold: true };
});
const stepClock = (page: Page, steps: number) => page.evaluate((n) => {
  Object.assign((window as unknown as { __graphModeClock: object }).__graphModeClock, { steps: n, dt: 1 / 60 });
}, steps);
const clockSpent = (page: Page) => page.evaluate(() => (window as unknown as { __graphModeClock: { steps?: number } }).__graphModeClock.steps ?? 0);

test("the transition, frame by frame: concepts start where the dashboard drew them and return there", async ({ browser, page }) => {
  await openDashboard(browser, page);
  const node = await dashboardConcept(page);
  const id = (await node.getAttribute("data-node-id"))!;
  await dot(node).click();
  await expect(page.getByTestId("stage-concept-card")).toHaveAttribute("data-card-state", "open");
  // The dashboard pans to the card's concept; read the places once it rests.
  let before: Centres = {};
  await expect.poll(async () => {
    const now = await dashboardCentres(page);
    const moved = furthest(before, now);
    before = now;
    return moved;
  }).toBeLessThan(0.1);
  expect(Object.keys(before).length).toBeGreaterThan(4);

  // ── In, frame 0: the clock is held, so the crossing cannot move on ───────
  await holdClock(page);
  await page.getByTestId("dashboard-graph-mode").click();
  await expect(page).toHaveURL(/\/dashboard\/graph\?/);
  await expect(page.getByTestId("graph-mode-canvas")).toBeAttached();
  // The dashboard's own drawing is what shows; Graph Mode's look is at 0.
  await expect(page.getByTestId("graph-mode-morph").locator("svg")).toHaveCount(1);
  await expect(page.getByTestId("graph-mode-map-layers")).toHaveCSS("opacity", "0");
  await expect(page.getByTestId("dashboard-stage-panels")).toHaveCount(0);
  await expect.poll(async () => furthest(before, await mapCentres(page)), { message: "every concept is within 2px of where the dashboard drew it" }).toBeLessThanOrEqual(2);

  // ── In, to the end ───────────────────────────────────────────────────────
  await stepClock(page, 150);
  await expect.poll(() => clockSpent(page), { timeout: 20_000 }).toBe(0);
  await mapAtRest(page);
  await expect(page.getByTestId("graph-mode-map-layers")).toHaveCSS("opacity", "1");
  expect(furthest(before, await mapCentres(page)), "the map is laid out its own way").toBeGreaterThan(2);
  await expect(page.getByTestId("stage-concept-card")).toHaveAttribute("data-card-state", "open");
  await expect(page.getByTestId("graph-mode-lens-result")).toHaveAttribute("aria-label", "Ready now");

  // ── Out: Exit steps back; the page changes near the end of the run ───────
  await page.getByTestId("graph-mode-exit").click();
  await expect(page.getByTestId("graph-mode-morph").locator("svg")).toHaveCount(1);
  await expect(page).toHaveURL(/\/dashboard\/graph\?/); // held: still on the map
  await stepClock(page, 150);
  await expect(page).toHaveURL(new RegExp(`/dashboard\\?node=${encodeURIComponent(id)}`), { timeout: 20_000 });
  await expect(page.getByTestId("dashboard-stage-panels")).toBeVisible();
  await expect(page.getByTestId("stage-concept-card")).toHaveAttribute("data-card-state", "open");
  await expect(page.locator("[data-graph-mode-curtain]")).toHaveCount(0);
  await expect(page.getByTestId("graph-mode-canvas")).toHaveCount(0);
  await expect.poll(async () => furthest(before, await dashboardCentres(page)), { message: "the dashboard draws every concept where it was" }).toBeLessThanOrEqual(2);
});

test("reduced motion and a direct link cross with a fade: nothing travels", async ({ browser, page }) => {
  await enableGraphMode(browser);

  // Reduced motion: the dashboard's drawing is never carried over.
  const ctx = await browser.newContext({
    storageState: await mintStorageState(USER_ACTIVE, "Rich"),
    reducedMotion: "reduce",
    viewport: { width: 1440, height: 900 },
  });
  const calm = await ctx.newPage();
  await calm.goto(`${FRONTEND_URL}/dashboard`);
  await expect(calm.locator("[data-testid='graph-node']").first()).toBeVisible();
  await holdClock(calm); // were anything to travel, it would be caught at frame 0
  await calm.getByTestId("dashboard-graph-mode").click();
  await expect(calm).toHaveURL(/\/dashboard\/graph/);
  await expect(calm.getByTestId("graph-mode-lenses")).toBeVisible();
  await expect(calm.getByTestId("graph-mode-morph").locator("svg")).toHaveCount(0);
  await expect(calm.getByTestId("graph-mode-map-layers")).toHaveCSS("opacity", "1");
  // Statuses are still: no ring, mote or halo plays.
  const moving = await calm.locator("[data-testid='graph-mode-canvas'] [data-motion] div").evaluateAll((els) =>
    els.filter((el) => getComputedStyle(el).display !== "none" && getComputedStyle(el).animationName !== "none").length);
  expect(moving).toBe(0);
  await calm.getByTestId("graph-mode-exit").click();
  await expect(calm).toHaveURL(/\/dashboard(\?|$)/);
  await expect(calm.getByTestId("dashboard-stage-panels")).toBeVisible();
  await ctx.close();

  // A direct link: there is no dashboard drawing to hand over.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto(`${FRONTEND_URL}/dashboard/graph`);
  await mapAtRest(page);
  // With motion allowed, a lit status plays: Ready now opens with its
  // concepts ringed (U17).
  const ready = page.locator("[data-testid='graph-mode-canvas'] [data-motion='ready']").first();
  await expect(ready).toBeAttached();
  expect(await ready.locator("div").evaluateAll((els) => [...new Set(els.map((el) => getComputedStyle(el).animationName))].filter((n) => n !== "none").sort()))
    .toEqual(["gm-glow", "gm-ring"]);
  await page.getByTestId("graph-mode-exit").click();
  await expect(page).toHaveURL(/\/dashboard(\?|$)/);
  await expect(page.getByTestId("dashboard-stage-panels")).toBeVisible();
  await expect(page.getByTestId("graph-mode-canvas")).toHaveCount(0);
});
