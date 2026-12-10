/**
 * The two links between the dashboard and Graph Mode
 * (docs/design/graph-mode-spec.html, U15 and "The transition"), plus the
 * lasso's link into the quiz. One function each, so the link, the screen and
 * the tests spell the URLs the same.
 */

import { START_PARAM } from "@/lib/toolHrefs";

/** Graph Mode's route. The dashboard's link and quiz v2's back link
 *  (`lib/quizV2/entry.ts`, "Graph Mode") key on it. */
export const GRAPH_MODE_PATH = "/dashboard/graph";
/** The dashboard's route. */
export const DASHBOARD_PATH = "/dashboard";

export type GraphModeLinkState = {
  /** The open concept card, re-opened on the map. */
  node?: string | null;
  /** The dashboard's selected term ("" = All semesters, which is not carried). */
  semester?: string | null;
  /** The dashboard's search box, pre-filled into Graph Mode's. */
  q?: string | null;
};

/** Drops blanks, so "All semesters" and an empty search leave no param behind. */
function put(p: URLSearchParams, key: string, value: string | null | undefined): void {
  const v = (value ?? "").trim();
  if (v) p.set(key, v);
}

/**
 * Where the dashboard's **Graph Mode** button goes, carrying what the student
 * was looking at. The params are always written in this order, so two calls
 * with the same state give the same string (tests compare URLs, not sets).
 */
export function graphModeHref(state: GraphModeLinkState = {}): string {
  const p = new URLSearchParams();
  put(p, "node", state.node);
  put(p, "semester", state.semester);
  put(p, "q", state.q);
  const qs = p.toString();
  return qs ? `${GRAPH_MODE_PATH}?${qs}` : GRAPH_MODE_PATH;
}

/**
 * Where Graph Mode's **Exit** goes: the dashboard with that concept's card
 * open (`DashboardStage` reads `?node=` as `focusNodeId`).
 */
export function dashboardHref(node?: string | null): string {
  const id = (node ?? "").trim();
  return id ? `${DASHBOARD_PATH}?node=${encodeURIComponent(id)}` : DASHBOARD_PATH;
}

/**
 * Where the lasso's **Quiz these together** goes (7.8): ONE quiz v2 over the
 * circled concepts, started on arrival, coming back to Graph Mode.
 *
 * Spelled the way `lib/quizV2/entry.ts::readEntry` reads it: `concepts=` is
 * the ids comma-joined in the order given (repeats and blanks dropped),
 * `start=1` skips the quiz home, and `return=/dashboard/graph` is where Back
 * and Leave go, labelled "Graph Mode". `from=dashboard` is the cards' own
 * source, so the session records its entry as `dashboard`.
 */
export function graphModeQuizHref(conceptIds: readonly string[]): string {
  const ids = [...new Set(conceptIds.map((id) => id.trim()).filter(Boolean))];
  const p = new URLSearchParams();
  if (ids.length) p.set("concepts", ids.join(","));
  p.set("from", "dashboard");
  p.set("return", GRAPH_MODE_PATH);
  p.set(START_PARAM, "1");
  return `/quiz?${p.toString()}`;
}

/**
 * The dashboard URL Graph Mode was opened from, remembered for this tab only.
 *
 * It answers the one question `router.back()` needs: is the entry behind us
 * the dashboard? A deep link — a quiz coming back to `/dashboard/graph?node=`,
 * or a pasted URL — has no dashboard behind it, and going back there would
 * leave the app.
 */
export const GRAPH_MODE_FROM_KEY = "sapling.graphMode.from";

/**
 * `href` must be the dashboard URL the student is leaving — the entry
 * `router.back()` would return to — not the URL Exit will point at. The two
 * differ whenever a card is open: the dashboard holds the open card in
 * component state, so its URL carries no `?node=`. Storing the Exit target
 * here would make the two compare equal and send `back()` to a dashboard
 * without the concept on it.
 */
export function rememberDashboardOrigin(href: string): void {
  try {
    window.sessionStorage.setItem(GRAPH_MODE_FROM_KEY, href);
  } catch {
    // Private mode or storage off: Exit pushes instead of going back.
  }
}

export function readDashboardOrigin(): string | null {
  try {
    return window.sessionStorage.getItem(GRAPH_MODE_FROM_KEY);
  } catch {
    return null;
  }
}

export function forgetDashboardOrigin(): void {
  try {
    window.sessionStorage.removeItem(GRAPH_MODE_FROM_KEY);
  } catch {
    // Nothing to clear if storage is unreadable.
  }
}

/**
 * Focus across the crossing. Graph Mode makes the app shell `inert` while it
 * covers the window, so the dashboard's Graph Mode link loses focus on the
 * way in; Exit marks the way back so the dashboard can give it back to that
 * link. Module state, not storage: it only has to survive the client-side
 * page change Exit makes, and it goes stale after `EXIT_FOCUS_MS` so a later,
 * unrelated arrival on the dashboard never steals focus.
 */
export const EXIT_FOCUS_MS = 10_000;
let exitedAt: number | null = null;

/** Graph Mode's Exit is on its way to the dashboard. */
export function markExitToDashboard(): void {
  exitedAt = Date.now();
}

/** True once, when the dashboard was just reached by Graph Mode's Exit. */
export function takeExitFocus(): boolean {
  const at = exitedAt;
  exitedAt = null;
  return at !== null && Date.now() - at < EXIT_FOCUS_MS;
}
