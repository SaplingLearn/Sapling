/**
 * Graph Mode's calls to its own router (`backend/routes/graph_mode.py`).
 *
 * These live here rather than in `lib/api.ts` because they are this feature's
 * surface and nothing else reads them — and `lib/api.ts` is already at its
 * max-lines ceiling. They use the same `fetchJSON` as every other client, so
 * auth, errors and the degraded-flag handling behave identically.
 *
 * Every path is behind the `graph_mode` flag: with it off the whole router
 * 404s, exactly as if the feature were not deployed.
 */
import { consumeChatStream, fetchJSON, LOOP_STREAM, type StreamChatHandlers } from "@/lib/api";
import type { GraphMap } from "./types";

function query(semester?: string): string {
  return semester ? `?semester=${encodeURIComponent(semester)}` : "";
}

/** Everything Graph Mode draws, in one read. */
export const getGraphMap = (userId: string, semester?: string) =>
  fetchJSON<GraphMap>(`/api/graph-mode/${userId}/map${query(semester)}`);

/** Directions to a concept: every unmastered step, in build order. */
export const getRoute = (userId: string, targetId: string, semester?: string) =>
  fetchJSON<{
    stops: { id: string; minutes: number }[];
    total_minutes: number;
    from_id: string | null;
    skipped_ids: string[];
  }>(`/api/graph-mode/${userId}/route${query(semester)}`, {
    method: "POST",
    body: JSON.stringify({ target_id: targetId }),
  });

/** Why am I stuck on this? The weakest chain underneath it. */
export const getTrace = (userId: string, conceptId: string, semester?: string) =>
  fetchJSON<{ chain: string[] | null }>(
    `/api/graph-mode/${userId}/trace${query(semester)}`,
    { method: "POST", body: JSON.stringify({ concept_id: conceptId }) },
  );

/** Pretend these are mastered: what opens, and how courses move. */
export const getWhatIf = (userId: string, pretendIds: string[], semester?: string) =>
  fetchJSON<{
    opens: string[];
    course_avgs: { course_id: string; before: number; after: number }[];
  }>(`/api/graph-mode/${userId}/what-if${query(semester)}`, {
    method: "POST",
    body: JSON.stringify({ pretend_ids: pretendIds }),
  });

/** The concepts on one exam that slip the most before it. */
export const getExamSlips = (
  userId: string,
  assignmentId: string,
  semester?: string,
  limit = 3,
) =>
  fetchJSON<{
    rows: { concept_id: string; now: number; then: number }[];
    coverage: "topics" | "course";
  }>(
    `/api/graph-mode/${userId}/exams/${assignmentId}/slips${query(semester)}${
      semester ? "&" : "?"
    }limit=${limit}`,
  );

/** "Plan these": store concepts as the student's plan (7.7). */
export const addToPlan = (userId: string, nodeIds: string[], source: "what_if" | "ready" | "route") =>
  fetchJSON<{ added: string[]; already: string[] }>(`/api/graph-mode/${userId}/plan`, {
    method: "POST",
    body: JSON.stringify({ node_ids: nodeIds, source }),
  });

/** What only the browser knows happened (spec 8.8): enums and counts, nothing else. */
export type GraphModeEvent =
  | { event: "opened"; concepts: number; courses: number }
  | { event: "lens"; lens: "ready" | "exam" | "bridges" }
  | { event: "lasso"; count: number };

/** Report a usage event. Never throws and is never awaited: a lost event must not touch the screen. */
export function reportEvent(userId: string | null | undefined, event: GraphModeEvent): void {
  if (!userId) return;
  void fetchJSON<{ ok: boolean }>(`/api/graph-mode/${userId}/events`, { method: "POST", body: JSON.stringify(event) }).catch(() => undefined);
}

/** What Clov's turn is about, as ids: the server rebuilds the facts itself (7.5). */
export type GraphContext = {
  kind: "route" | "trace" | "what_if" | "concept" | "lens" | "lasso";
  node_ids: string[];
  target_id?: string;
};

/**
 * Clov is the tutor: a "just ask" chat (backend services/just_ask.py) that
 * opens on the first question typed in the panel, as the Tutor page's does
 * (lib/chatStart.ts). The first event names the chat (`onSession`), then the
 * answer streams; `done` carries `session_id`, or `null` with the
 * crisis-support card when nothing was opened.
 */
export const startClov = (userId: string, topic: string, courseId: string | undefined, message: string, context: GraphContext, handlers: StreamChatHandlers = {}) =>
  consumeChatStream(
    "/api/learn/loop/start-session/stream",
    { user_id: userId, topic, course_id: courseId, origin: "just_ask", message, use_shared_context: true, graph_context: context },
    handlers,
    LOOP_STREAM,
  );

/** A follow-up in Clov's chat. `graph_context` rides every turn: it is how the tutor is told what the map is showing now. */
export const askClov = (sessionId: string, userId: string, message: string, context: GraphContext, turnId: string, handlers: StreamChatHandlers = {}) =>
  consumeChatStream(
    "/api/learn/loop/chat/stream",
    { session_id: sessionId, user_id: userId, message, use_shared_context: true, turn_id: turnId, graph_context: context },
    handlers,
    LOOP_STREAM,
  );
