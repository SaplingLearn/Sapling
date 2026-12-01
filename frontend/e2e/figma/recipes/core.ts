import { expect, type Page } from "@playwright/test";

import {
  NODE_RECURSION,
  hold,
  mockError,
  mockJson,
  storage,
  text,
  visible,
} from "../helpers";
import type { RecipeBook } from "../types";

/**
 * 01 — dashboard / learn / tree / shared graph
 * (docs/figma/inventory/01-dashboard-learn-tree.md).
 *
 * Nothing here persists: every mutating endpoint a recipe touches (course
 * color/delete, node add/delete) is mocked.
 */

// ── URL patterns (matched against pathname + search) ─────────────────────
const GRAPH = /^\/api\/graph\/[^/]+(\?.*)?$/;
const COURSES = /^\/api\/graph\/[^/]+\/courses$/;
const COURSE_COLOR = /^\/api\/graph\/[^/]+\/courses\/[^/]+\/color$/;
const COURSE_ITEM = /^\/api\/graph\/[^/]+\/courses\/[^/]+$/;
const RECS = /^\/api\/graph\/[^/]+\/recommendations/;
const SESSIONS_LIST = /^\/api\/learn\/sessions\/[^/]+\?limit=/;
const UPCOMING = /^\/api\/calendar\/upcoming\//;
const ONBOARDING_SEARCH = /^\/api\/onboarding\/courses/;

const EMPTY_GRAPH = {
  nodes: [],
  edges: [],
  stats: { streak: 0, mastered: 0, total_nodes: 0, learning: 0, struggling: 0, unexplored: 0 },
};

// ── Local helpers ──────────────────────────────────────────────────────────

/** Fetch the REAL response and rewrite its JSON before the page sees it. */
async function patchJson<T = any>( // eslint-disable-line @typescript-eslint/no-explicit-any
  page: Page,
  pattern: RegExp,
  fn: (body: T) => T | void,
  method = "GET",
): Promise<void> {
  await page.route(
    (url) => pattern.test(url.pathname + url.search),
    async (route) => {
      if (route.request().method() !== method) return route.fallback();
      const res = await route.fetch();
      const body = (await res.json()) as T;
      const out = fn(body) ?? body;
      await route.fulfill({ response: res, json: out });
    },
  );
}

/**
 * Swallow the given setTimeout delays so time-boxed UI holds for the capture:
 * 5000 = toast auto-dismiss (ToastProvider), 3000 = useConfirm's armed window.
 */
async function pinTimers(page: Page, delays: number[]): Promise<void> {
  await page.addInitScript((ds) => {
    const orig = window.setTimeout.bind(window);
    window.setTimeout = ((fn: TimerHandler, ms?: number, ...args: unknown[]) =>
      ds.includes(Number(ms)) ? 0 : orig(fn, ms, ...args)) as typeof window.setTimeout;
  }, delays);
}
const pinToasts = (page: Page) => pinTimers(page, [5000]);

/**
 * Freeze hover/focus/drag state: after this, pointer/mouse/focus events stop
 * at window capture, so the harness's mouse.move(0,0) + blur() cannot reach
 * React (or the graph's pointer handlers) and tear the state down.
 */
async function freeze(page: Page): Promise<void> {
  await page.evaluate(() => {
    const stop = (e: Event) => e.stopImmediatePropagation();
    for (const t of [
      "pointerover", "pointerenter", "pointerout", "pointerleave", "pointermove", "pointerup", "pointercancel",
      "mouseover", "mouseenter", "mouseout", "mouseleave", "mousemove", "mouseup",
      "focusout", "blur", "lostpointercapture",
    ]) {
      window.addEventListener(t, stop, true);
    }
  });
}

/** The 2D SVG circle of one node. */
function nodeCircle(page: Page, nodeId: string) {
  return page
    .locator(`[data-testid="graph-node"][data-node-id="${nodeId}"]`)
    .first()
    .getByTestId("graph-node-circle")
    .first();
}

async function waitGraph(page: Page): Promise<void> {
  await expect(
    page.getByTestId("graph-container").first().getByTestId("graph-node").first(),
  ).toBeVisible({ timeout: 30_000 });
}

async function toast(page: Page, t: string | RegExp): Promise<void> {
  await expect(page.getByRole("status").filter({ hasText: t }).first()).toBeVisible({ timeout: 15_000 });
}

async function openDashboard(page: Page): Promise<void> {
  await page.goto("/dashboard");
  // The graph header renders in every layout once the load lands (the
  // review-due CTA this used to wait on was removed with #753).
  await expect(page.getByText(/concepts across/)).toBeVisible({ timeout: 30_000 });
}

async function openCoursesKey(page: Page): Promise<void> {
  // The Courses card shows while the panels are shown (the default); this
  // just waits for it to mount.
  await visible(page, "dashboard-courses-manage");
}

async function openManageModal(page: Page): Promise<void> {
  await openDashboard(page);
  await openCoursesKey(page);
  await page.getByTestId("dashboard-courses-manage").click();
  await text(page, "Personal learning");
}

/** The dashboard's stage: the knowledge graph, drawn and settled. */
async function openGraph(page: Page): Promise<void> {
  await openDashboard(page);
  await waitGraph(page);
}

// ── Fixtures ───────────────────────────────────────────────────────────────

function assignment(id: string, title: string, due: string, type: string, course: string) {
  return { id, user_id: "rich-user-active", title, due_date: due, assignment_type: type, course_name: course };
}

// Frozen clock: 2026-03-11T12:00:00Z.
const CHIP_ASSIGNMENTS = [
  assignment("fig-a1", "Problem Set 4", "2026-03-11T10:00:00Z", "homework", "Introduction to Computer Science"), // OVERDUE
  assignment("fig-a2", "Reading Quiz 3", "2026-03-11T20:00:00Z", "quiz", "Cell Biology"), // 8H
  assignment("fig-a3", "Lab Report 2", "2026-03-13T09:00:00Z", "project", "Linear Algebra"), // 2D warn
  assignment("fig-a4", "Midterm 1", "2026-03-17T14:00:00Z", "exam", "Introduction to Computer Science"), // 7D info
];

// ── Recipes ────────────────────────────────────────────────────────────────

export const RECIPES_CORE: RecipeBook = {
  // ── Shared KnowledgeGraph ───────────────────────────────────────────────
  "graph/2d-populated": {
    run: async (page) => {
      await openGraph(page);
      await visible(page, "graph-zoom-in");
    },
  },

  "graph/2d-empty": {
    run: async (page) => {
      await mockJson(page, GRAPH, EMPTY_GRAPH);
      await openDashboard(page);
      await visible(page, "graph-container");
      await expect(page.getByTestId("graph-node")).toHaveCount(0);
    },
  },

  "graph/node-hover-tooltip": {
    run: async (page) => {
      await openGraph(page);
      await page.waitForTimeout(1_500); // layout settles before aiming
      await nodeCircle(page, NODE_RECURSION).hover({ force: true });
      // On the stage a hover peeks the concept card beside the node.
      await expect(page.getByTestId("stage-concept-card")).toHaveAttribute("data-card-state", "peek", { timeout: 10_000 });
      await freeze(page);
    },
  },

  "graph/highlight-pulse": {
    run: async (page) => {
      await page.goto("/dashboard?suggest=Recursion");
      await text(page, "Try this next:");
      await page.getByRole("button", { name: "Fullscreen graph" }).click();
      await text(page, "Press Esc to exit");
      await waitGraph(page);
      await expect(
        page.locator(`[data-testid="graph-node"][data-node-id="${NODE_RECURSION}"] animate`).first(),
      ).toBeAttached();
    },
  },

  "graph/node-dragging": {
    run: async (page) => {
      await openGraph(page);
      await page.waitForTimeout(1_500);
      const box = await nodeCircle(page, NODE_RECURSION).boundingBox();
      if (!box) throw new Error("recursion node has no box");
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 40, y + 20, { steps: 4 });
      await page.mouse.move(x + 90, y + 50, { steps: 4 });
      await freeze(page);
      // Drag hides the hover card.
      await expect(page.getByTestId("stage-concept-card")).toHaveCount(0);
    },
  },

  // ── /dashboard ──────────────────────────────────────────────────────────
  "dashboard/loading": {
    run: async (page) => {
      await hold(page, GRAPH);
      await page.goto("/dashboard");
      await expect(page.locator(".skeleton").first()).toBeVisible({ timeout: 30_000 });
      await expect(page.getByText(/concepts across/)).toHaveCount(0);
    },
  },

  "dashboard/error": {
    run: async (page) => {
      await mockError(page, GRAPH, 500, "Internal Server Error", "GET");
      await page.goto("/dashboard");
      await text(page, "Couldn't load dashboard");
      await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
    },
  },

  "dashboard/populated-sidebar": {
    run: async (page) => {
      await page.goto("/dashboard");
      await visible(page, "dashboard-plan");
      await expect(page.getByTestId("graph-node").first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(3_000); // typewriter greeting + quote settle
    },
  },

  "dashboard/greeting-typing": {
    run: async (page) => {
      // Let the 55ms typewriter tick 9 times, then stall it mid-word.
      await page.addInitScript(() => {
        const orig = window.setInterval.bind(window);
        window.setInterval = ((fn: TimerHandler, ms?: number, ...args: unknown[]) => {
          if (ms !== 55 || typeof fn !== "function") return orig(fn, ms, ...args);
          let n = 0;
          return orig((...a: unknown[]) => {
            n += 1;
            if (n <= 9) (fn as (...x: unknown[]) => void)(...a);
          }, ms, ...args);
        }) as typeof window.setInterval;
      });
      await openDashboard(page);
      await page.waitForTimeout(1_500);
      await expect(page.locator("h1").first()).not.toContainText(",");
      await expect(page.locator("p.body-serif[aria-hidden='true']").first()).toBeAttached();
    },
  },

  "dashboard/greeting-no-name": {
    run: async (page) => {
      await storage(page, {
        sapling_user: JSON.stringify({ id: "rich-user-active", name: "", avatar: "" }),
      });
      await patchJson(page, /^\/api\/auth\/me/, (me) => {
        me.name = "";
      });
      await openDashboard(page);
      await expect(page.locator("h1").first()).toContainText("Welcome back", { timeout: 15_000 });
      await page.waitForTimeout(1_500);
    },
  },

  "dashboard/streak-zero": {
    run: async (page) => {
      await patchJson(page, GRAPH, (g) => {
        g.stats = { ...g.stats, streak: 0 };
      });
      await openDashboard(page);
      await text(page, "Personal best: 0");
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/streak-active": {
    run: async (page) => {
      await openDashboard(page);
      await expect(page.getByText(/^Personal best: [1-9]\d*$/).first()).toBeVisible({ timeout: 30_000 });
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/mastered-empty": {
    run: async (page) => {
      await patchJson(page, GRAPH, (g) => {
        g.stats = { ...g.stats, mastered: 0, total_nodes: 0 };
      });
      await openDashboard(page);
      await text(page, "no concepts yet");
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/sessions-empty": {
    run: async (page) => {
      await mockJson(page, SESSIONS_LIST, { sessions: [] });
      await openDashboard(page);
      await text(page, "No recent sessions — start learning to fill this in.");
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/upcoming-empty": {
    run: async (page) => {
      await mockJson(page, UPCOMING, { assignments: [] });
      await openDashboard(page);
      await text(page, "No upcoming assignments.");
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/upcoming-chips": {
    run: async (page) => {
      await mockJson(page, UPCOMING, { assignments: CHIP_ASSIGNMENTS });
      await openDashboard(page);
      await text(page, "OVERDUE");
      await expect(page.locator(".chip--warn").first()).toHaveText("2D");
      await expect(page.locator(".chip--info").first()).toHaveText("7D");
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/empty-new-student": {
    run: async (page) => {
      await mockJson(page, GRAPH, EMPTY_GRAPH);
      await mockJson(page, COURSES, { courses: [] }, { method: "GET" });
      await mockJson(page, RECS, { recommendations: [] });
      await mockJson(page, SESSIONS_LIST, { sessions: [] });
      await mockJson(page, UPCOMING, { assignments: [] });
      await openDashboard(page);
      await text(page, "No recent sessions — start learning to fill this in.");
      await text(page, "No upcoming assignments.");
      await text(page, "no concepts yet");
      await expect(page.getByTestId("dashboard-courses-key")).toHaveCount(0);
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/courses-key-expanded": {
    run: async (page) => {
      await openDashboard(page);
      await openCoursesKey(page);
      await expect(page.getByTestId("dashboard-course-rows")).toBeVisible();
      await page.waitForTimeout(1_500);
    },
  },

  "dashboard/courses-key-empty-term": {
    run: async (page) => {
      // A stored term none of the courses belong to; the graph/recs fetches
      // are served unscoped so the backend never sees the made-up term.
      await storage(page, { sapling_active_semester: "Summer 2027" });
      for (const p of [GRAPH, RECS]) {
        await page.route(
          (url) => p.test(url.pathname + url.search),
          async (route) => {
            const u = new URL(route.request().url());
            u.searchParams.delete("semester");
            await route.fulfill({ response: await route.fetch({ url: u.toString() }) });
          },
        );
      }
      await openDashboard(page);
      await text(page, "Nothing enrolled this semester.");
    },
  },

  "dashboard/courses-key-hidden": {
    run: async (page) => {
      await mockJson(page, COURSES, { courses: [] }, { method: "GET" });
      await openDashboard(page);
      await waitGraph(page);
      await expect(page.getByTestId("dashboard-courses-key")).toHaveCount(0);
      await page.waitForTimeout(1_500);
    },
  },

  "dashboard/suggest-banner": {
    run: async (page) => {
      await page.goto("/dashboard?suggest=Recursion");
      await text(page, "Try this next:");
      await expect(page.getByRole("button", { name: "Start quiz" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Dismiss" })).toBeVisible();
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/fullscreen-graph": {
    run: async (page) => {
      await openDashboard(page);
      await page.getByRole("button", { name: "Fullscreen graph" }).click();
      await text(page, "Knowledge map — fullscreen");
      await text(page, "Press Esc to exit");
      await waitGraph(page);
    },
  },

  "dashboard/manage-courses-modal": {
    run: async (page) => {
      await openManageModal(page);
      await expect(page.getByRole("button", { name: "All semesters" })).toBeVisible();
      await expect(page.getByLabel("Search courses")).toBeVisible();
      await page.waitForTimeout(1_000); // catalog search (200ms debounce) lands
    },
  },

  "dashboard/manage-courses-modal-empty": {
    run: async (page) => {
      // Sidebar layout hides the cog with 0 courses; the topnav panel keeps
      // its "Courses & Semesters" button.
      await storage(page, { sapling_layout: "topnav" });
      await mockJson(page, COURSES, { courses: [] }, { method: "GET" });
      await mockJson(page, ONBOARDING_SEARCH, { courses: [] });
      await openDashboard(page);
      await page.getByRole("button", { name: "Courses & Semesters" }).click();
      await text(page, "No semesters yet — add a course below.");
      await text(page, "No courses in this semester yet.");
      await text(page, "No matches.");
    },
  },

  "dashboard/manage-courses-searching": {
    run: async (page) => {
      await hold(page, ONBOARDING_SEARCH);
      await openManageModal(page);
      await page.getByLabel("Search courses").fill("CS 2");
      await text(page, "Searching…");
    },
  },

  "dashboard/toast-color-updated": {
    run: async (page) => {
      await pinToasts(page);
      await mockJson(page, COURSE_COLOR, { updated: true }, { method: "PATCH" });
      await openManageModal(page);
      const hex = page.locator("input.mono").first();
      await hex.fill("#3e6f8a");
      await hex.press("Enter");
      await toast(page, "Color updated");
    },
  },

  "dashboard/toast-course-removed": {
    run: async (page) => {
      await pinToasts(page);
      await mockJson(page, COURSE_ITEM, { deleted: true }, { method: "DELETE" });
      await openManageModal(page);
      const remove = page.getByRole("button", { name: "Remove course" }).first();
      await remove.click();
      await page.getByRole("button", { name: "Click again" }).first().click();
      await toast(page, /^Removed /);
    },
  },

  "dashboard/toast-failed": {
    run: async (page) => {
      await pinToasts(page);
      await mockError(page, COURSE_COLOR, 500, "Internal Server Error", "PATCH");
      await openManageModal(page);
      const hex = page.locator("input.mono").first();
      await hex.fill("#b4562c");
      await hex.press("Enter");
      await toast(page, /^Failed:/);
    },
  },

  "dashboard/topnav-populated": {
    run: async (page) => {
      await storage(page, { sapling_layout: "topnav" });
      await openDashboard(page);
      await text(page, "This week");
      await text(page, "Learn next");
      await waitGraph(page);
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/topnav-streak-strip": {
    run: async (page) => {
      // Frozen today = Wed 2026-03-11: Mon + Wed studied, Tue missed, Thu+ future.
      await storage(page, { sapling_layout: "topnav" });
      await patchJson(page, GRAPH, (g) => {
        const concepts = g.nodes.filter((n: { is_subject_root?: boolean }) => !n.is_subject_root);
        concepts.forEach((n: { last_studied_at: string | null }, i: number) => {
          n.last_studied_at = i % 2 === 0 ? "2026-03-09T15:00:00Z" : "2026-03-11T09:00:00Z";
        });
        g.stats = { ...g.stats, streak: 12 };
      });
      await openDashboard(page);
      await text(page, "This week");
      await text(page, /12-day/);
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/topnav-learn-next-empty": {
    run: async (page) => {
      await storage(page, { sapling_layout: "topnav" });
      await mockJson(page, RECS, { recommendations: [] });
      await openDashboard(page);
      await text(page, "Nothing suggested yet — start a session.");
      await page.waitForTimeout(2_000);
    },
  },

  "dashboard/topnav-courses-empty": {
    run: async (page) => {
      await storage(page, { sapling_layout: "topnav" });
      await mockJson(page, COURSES, { courses: [] }, { method: "GET" });
      await openDashboard(page);
      await text(page, "No enrolled courses yet.");
      await page.waitForTimeout(2_000);
    },
  },

  // ── /learn ──────────────────────────────────────────────────────────────
  // The legacy Learn screen's recipes went with it: /learn is the learning
  // loop's tutor for every student.
  "learn/disclaimer-modal": {
    run: async (page) => {
      // Runs after the harness's ack init script → the modal shows.
      await page.addInitScript(() => window.localStorage.removeItem("sapling_disclaimer_ack"));
      await page.goto("/learn");
      await expect(page.getByRole("dialog", { name: "Sapling uses AI" })).toBeVisible({ timeout: 30_000 });
      await expect(page.getByRole("button", { name: "Got it" })).toBeVisible();
    },
  },
};
