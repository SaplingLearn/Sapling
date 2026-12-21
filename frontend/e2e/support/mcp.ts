/**
 * Network-layer stand-ins for connecting Claude (Trov #168, #169), shaped
 * after backend/routes/mcp.py (the backend ships in the same change; these
 * journeys have not been moved onto it yet): the `mcp_connect`
 * flag, the /api/mcp/* routes of the shared contract, and the provenance
 * fields on the notes list. Every route is fulfilled in the browser
 * (page.route); nothing reaches the backend for them.
 *
 * Once the backend serves these, the journeys can drop `mockMcp` and set the
 * flag with `setFlagDefault("mcp_connect", "on")` (support/db.ts) instead.
 */
import type { APIResponse, Page, Route } from "@playwright/test";

export const SERVER_URL = "https://api.saplinglearn.com/mcp";
export const CLAUDE_CALLBACK = "https://claude.ai/api/mcp/auth_callback?code=e2e&state=e2e";

type Scopes = { notes: boolean; files: boolean; deadlines: boolean; bugs: boolean };

export type McpMock = {
  connected: boolean;
  scopes: Scopes;
  courseIds: string[] | null;
  createdAt: string;
  /** Make the next N PATCHes fail with a 503 (the rollback journey). */
  failPatches: number;
  patches: unknown[];
  deletes: number;
  decisions: { allow: boolean }[];
  /** Consent request ids the stand-in answers as expired (410). */
  expired: Set<string>;
};

/** `/api/flags` as the stack answers it, plus `mcp_connect: "on"`. */
export async function forceMcpFlag(page: Page, variant: "on" | "off" = "on"): Promise<void> {
  await page.route("**/api/flags", async (route) => {
    const res = await route.fetch();
    const body = (await res.json()) as { flags?: Record<string, string> };
    await route.fulfill({ response: res, json: { ...body, flags: { ...(body.flags ?? {}), mcp_connect: variant } } });
  });
}

function connectionBody(m: McpMock) {
  return {
    connected: m.connected,
    server_url: SERVER_URL,
    connection: m.connected
      ? {
          id: "e2e-conn",
          client_name: "Claude",
          created_at: m.createdAt,
          last_used_at: null,
          scopes: m.scopes,
          course_ids: m.courseIds,
        }
      : null,
    activity: m.connected
      ? [
          { kind: "note", title: "Dynamic programming recap", course_code: "CS 101", created_at: m.createdAt, href: "/notetaker?note=rich-note-cs-week1" },
          { kind: "bug_report", title: "quiz will not start after an upload", course_code: null, created_at: m.createdAt, href: null },
        ]
      : [],
    week_counts: m.connected ? { notes: 1, files: 0, deadlines: 0, bug_reports: 1 } : { notes: 0, files: 0, deadlines: 0, bug_reports: 0 },
  };
}

/** Route the contract's /api/mcp/* calls to an in-memory connection. */
export async function mockMcp(page: Page, initial: Partial<McpMock> = {}): Promise<McpMock> {
  const m: McpMock = {
    connected: false,
    scopes: { notes: true, files: true, deadlines: true, bugs: true },
    courseIds: null,
    createdAt: new Date().toISOString(),
    failPatches: 0,
    patches: [],
    deletes: 0,
    decisions: [],
    expired: new Set(),
    ...initial,
  };
  await page.route("**/api/mcp/connection", async (route: Route) => {
    const method = route.request().method();
    if (method === "PATCH") {
      const body = route.request().postDataJSON() as { scopes?: Partial<Scopes>; course_ids?: string[] | null };
      m.patches.push(body);
      if (m.failPatches > 0) {
        m.failPatches -= 1;
        return route.fulfill({ status: 503, json: { detail: "Service unavailable" } });
      }
      if (body.scopes) m.scopes = { ...m.scopes, ...body.scopes };
      if (body.course_ids !== undefined) m.courseIds = body.course_ids;
    } else if (method === "DELETE") {
      m.deletes += 1;
      m.connected = false;
      return route.fulfill({ json: { ok: true } });
    }
    return route.fulfill({ json: connectionBody(m) });
  });
  await page.route("**/api/mcp/oauth/request/*", async (route) => {
    const id = route.request().url().split("/").pop() ?? "";
    if (m.expired.has(id)) return route.fulfill({ status: 410, json: { detail: "expired" } });
    return route.fulfill({ json: { client_name: "Claude", user_display_name: "Rich Student", redirect_host: "claude.ai" } });
  });
  await page.route("**/api/mcp/oauth/request/*/decision", async (route) => {
    const body = route.request().postDataJSON() as { allow: boolean };
    m.decisions.push(body);
    m.connected = body.allow;
    return route.fulfill({ json: { redirect_to: CLAUDE_CALLBACK } });
  });
  // Claude's side of the redirect: a blank page stands in for claude.ai.
  await page.route("https://claude.ai/**", (route) => route.fulfill({ contentType: "text/html", body: "<title>Claude</title>" }));
  return m;
}

/**
 * The stack's notes list with the first `pending` notes marked as saved by
 * Claude and waiting for review; a `review_state: kept` PATCH is answered
 * here (the stack's notes route does not take it yet), every other PATCH
 * goes through.
 */
export async function markNotesFromClaude(page: Page, pending: number): Promise<{ kept: string[] }> {
  const kept: string[] = [];
  await page.route(/\/api\/notes\/user\/[^/?]+(\?.*)?$/, async (route) => {
    // Without the validator: a 304 has no body to add the fields to.
    const headers = { ...route.request().headers() };
    delete headers["if-none-match"];
    delete headers["if-modified-since"];
    let res: APIResponse;
    let body: { notes: { id: string }[] };
    try {
      res = await route.fetch({ headers });
      body = (await res.json()) as { notes: { id: string }[] };
    } catch (error) {
      // The page dropped this request while it was in flight (the list is
      // fetched again on mount and the first read is aborted): its response
      // is disposed, and the read that replaced it is answered by this same
      // handler. Anything else is a real failure.
      if (String(error).includes("disposed")) return;
      throw error;
    }
    const notes = body.notes.map((n, i) => ({
      ...n,
      source: i < pending ? "mcp" : "app",
      review_state: i < pending ? (kept.includes(n.id) ? "kept" : "pending") : null,
    }));
    await route.fulfill({ response: res, json: { ...body, notes } });
  });
  await page.route(/\/api\/notes\/[^/]+$/, async (route) => {
    const req = route.request();
    const body = req.method() === "PATCH" ? (req.postDataJSON() as { review_state?: string }) : null;
    if (body?.review_state === "kept") {
      const id = req.url().split("/").pop() ?? "";
      kept.push(id);
      return route.fulfill({ json: { id, review_state: "kept" } });
    }
    return route.fallback();
  });
  return { kept };
}
