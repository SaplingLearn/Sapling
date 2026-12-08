/**
 * How the dashboard stage's concept card reads a concept: its mastery, its
 * quiz history, and the graph a search leaves. (The Tree page that shared
 * this with the card is gone, #950.)
 */

import type { GraphEdge, GraphNode } from "@/lib/data";
import type { AttemptSummary } from "@/lib/quiz/types";
import { conceptIn, finishedAt, masteryPoints } from "@/lib/quizV2/history";
import type { QuizV2HistoryRow } from "@/lib/quizV2/types";
import { TIER_COLOR } from "@/lib/mastery";

export type Tier = "mastered" | "learning" | "struggling" | "unexplored";

/** One page of history is enough to find a single concept's attempts: the
 *  endpoint has no concept filter (gap G2), so the page is filtered client-side
 *  and 100 rows covers far more than the five we show. */
export const ATTEMPT_HISTORY_LIMIT = 100;
/** Rows in the card's "Recent quizzes" block. */
export const RECENT_QUIZ_ROWS = 5;
/** Sessions read for the card's "Sessions" block. */
export const SESSION_HISTORY_LIMIT = 50;

/** `p_delta` is a 0–1 fraction (`routes/quiz.py::attempt history`,
 *  `mastery_after - mastery_before`); the panel speaks in whole percent, the
 *  same unit as the Mastery tile above it. `null` is "the attempt recorded no
 *  move", not zero — say so with an em dash rather than inventing a number. */
export function formatMasteryDelta(delta: number | null | undefined): string {
  if (delta === null || delta === undefined || Number.isNaN(delta)) return "—";
  const pct = Math.round(delta * 100);
  return `${pct < 0 ? "−" : "+"}${Math.abs(pct)}%`;
}

/** Completed attempts sort by when they FINISHED; `created_at` is the fallback
 *  for a row whose `completed_at` never landed. */
export function attemptTime(a: AttemptSummary): number {
  const t = new Date(a.completed_at || a.created_at).getTime();
  return Number.isNaN(t) ? 0 : t;
}

// The legend's own words; the colours are lib/mastery's one set.
export const TIER_META: Record<Tier, { label: string; color: string }> = {
  mastered: { label: "Mastered", color: TIER_COLOR.mastered },
  learning: { label: "Learning", color: TIER_COLOR.learning },
  struggling: { label: "Struggling", color: TIER_COLOR.struggling },
  unexplored: { label: "Unexplored", color: TIER_COLOR.unexplored },
};

/** Whether a node answers a search: its name or its course contains it,
 *  ignoring case and the spaces round it. The one rule for the graph a search
 *  leaves and the results listed for it. */
export function matchesQuery(node: GraphNode, query: string): boolean {
  const q = query.trim().toLowerCase();
  return !q || node.name.toLowerCase().includes(q) || node.subject.toLowerCase().includes(q);
}

/**
 * The graph a search leaves: anything that doesn't match drops out, and a
 * link stays only while both its ends do.
 */
export function filterGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  query: string,
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  if (!query.trim()) return { nodes, edges };
  const kept = nodes.filter((n) => matchesQuery(n, query));
  const ids = new Set(kept.map((n) => n.id));
  const keptEdges = edges.filter(
    (e) => ids.has(typeof e.source === "string" ? e.source : "") && ids.has(typeof e.target === "string" ? e.target : ""),
  );
  return { nodes: kept, edges: keptEdges };
}

/** One row of a card's "Recent quizzes": a finished quiz on the concept,
 *  whichever quiz made it. */
export interface RecentQuiz {
  /** The older quiz's attempt id, or a quiz v2 session's. */
  id: string;
  /** When it finished, as the ISO time the row is dated by. */
  when: string;
  /** Epoch ms, for the newest-first order. */
  at: number;
  /** Right over asked. An attempt's whole score; for a session, which covers
   *  several concepts, its answers ON THIS concept. `null`: not recorded. */
  score: number | null;
  total: number | null;
  /** The concept's mastery move, as `formatMasteryDelta` writes it. */
  delta: string;
}

function attemptQuiz(a: AttemptSummary): RecentQuiz {
  return {
    id: a.quiz_id, when: a.completed_at || a.created_at, at: attemptTime(a),
    score: a.score, total: a.total, delta: formatMasteryDelta(a.p_delta),
  };
}

/** A session as one of ITS concepts' quizzes. A move of nothing reads as "no
 *  move recorded" (the dash), not "+0%": while nothing measures mastery a
 *  session stores the same value before and after. */
function sessionQuiz(row: QuizV2HistoryRow, conceptId: string): RecentQuiz | null {
  const concept = conceptIn(row, conceptId);
  const at = finishedAt(row);
  if (!concept || !row.completed_at || !Number.isFinite(at)) return null;
  const points = masteryPoints(concept);
  return {
    id: row.id, when: row.completed_at, at,
    score: concept.correct, total: concept.answered,
    delta: formatMasteryDelta(points ? points / 100 : null),
  };
}

/** A concept's completed quizzes, newest first, at most `RECENT_QUIZ_ROWS`:
 *  the older quiz's attempts and quiz v2's sessions, in one order.
 *  `GET /api/quiz/attempts` is user-scoped and unfiltered (gaps G2/G3), so the
 *  concept and the completed-status filter both happen here; `GET /history`
 *  lists finished sessions only, each naming the concepts it covered. Subject
 *  roots have no quizzes of their own: a course is never a concept. */
export function recentQuizzesFor(
  attempts: AttemptSummary[] | null,
  sessions: QuizV2HistoryRow[] | null,
  node: GraphNode | null,
): RecentQuiz[] {
  if (!node || node.is_subject_root) return [];
  const old = (attempts ?? [])
    .filter((a) => a.concept_node_id === node.id && a.status === "completed")
    .map(attemptQuiz);
  const v2 = (sessions ?? []).flatMap((s) => sessionQuiz(s, node.id) ?? []);
  return [...old, ...v2].sort((a, b) => b.at - a.at).slice(0, RECENT_QUIZ_ROWS);
}

/** A node's mastery as a card shows it (0–1): a concept's own, or for a
 *  course root its concepts' average (as the graph's tooltip does). */
export function cardMastery(node: GraphNode, nodes: GraphNode[]): number {
  if (!node.is_subject_root) return node.mastery_score || 0;
  const own = nodes.filter((n) => !n.is_subject_root && n.subject === node.subject);
  return own.length ? own.reduce((sum, n) => sum + (n.mastery_score || 0), 0) / own.length : 0;
}
