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
import { fetchJSON } from "@/lib/api";
import type { GraphMap, WeekDigest } from "./types";

function query(semester?: string): string {
  return semester ? `?semester=${encodeURIComponent(semester)}` : "";
}

/** Everything Graph Mode draws, in one read. */
export const getGraphMap = (userId: string, semester?: string) =>
  fetchJSON<GraphMap>(`/api/graph-mode/${userId}/map${query(semester)}`);

/** The seven-day digest behind the week replay. */
export const getGraphWeek = (userId: string, semester?: string) =>
  fetchJSON<WeekDigest>(`/api/graph-mode/${userId}/week${query(semester)}`);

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
