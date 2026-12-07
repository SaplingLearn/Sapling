/**
 * The two links between the dashboard and Graph Mode
 * (docs/design/graph-mode-spec.html, U15 and "The transition"). One function each way, so the
 * link, the screen and the tests spell the URLs the same.
 */

/** Graph Mode's route. The dashboard's link and `lib/quiz/exits.ts` key on it. */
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
