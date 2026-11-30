/**
 * What every concept-inspecting surface shares: the Tree page's side panel
 * and the dashboard stage's concept box show the same concept the same way,
 * filter the graph the same way, and read quiz history the same way.
 */

import type { GraphEdge, GraphNode } from "@/lib/data";
import type { AttemptSummary } from "@/lib/quiz/types";
import { TIER_COLOR } from "@/lib/mastery";

export type Tier = "all" | "mastered" | "learning" | "struggling" | "unexplored";

/** One page of history is enough to find a single concept's attempts: the
 *  endpoint has no concept filter (gap G2), so the page is filtered client-side
 *  and 100 rows covers far more than the five we show. */
export const ATTEMPT_HISTORY_LIMIT = 100;
/** Rows in the node panel's "Recent quizzes" block. */
export const RECENT_QUIZ_ROWS = 5;
/** Sessions read for the panel's "Sessions for this concept" block. */
export const SESSION_HISTORY_LIMIT = 50;

/** `mastery_delta` is a 0–1 fraction (`routes/quiz.py:1780`,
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
export const TIER_META: Record<Exclude<Tier, "all">, { label: string; color: string }> = {
  mastered: { label: "Mastered", color: TIER_COLOR.mastered },
  learning: { label: "Learning", color: TIER_COLOR.learning },
  struggling: { label: "Struggling", color: TIER_COLOR.struggling },
  unexplored: { label: "Unexplored", color: TIER_COLOR.unexplored },
};

/** The mastery filter's options: All, then each tier in its legend colour. */
export const TIER_OPTIONS: { value: Tier; label: string; color?: string }[] = [
  { value: "all", label: "All" },
  ...(Object.keys(TIER_META) as Array<Exclude<Tier, "all">>).map((t) => ({
    value: t as Tier,
    label: TIER_META[t].label,
    color: TIER_META[t].color,
  })),
];

/**
 * The graph a search and a mastery filter leave: concepts of another tier
 * drop out (course roots always stay, so the courses keep their place), and
 * so does anything whose name or course doesn't match the search; a link
 * stays only while both its ends do.
 */
export function filterGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  { query, tier }: { query: string; tier: Tier },
): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const q = query.trim().toLowerCase();
  if (!q && tier === "all") return { nodes, edges };
  const kept = nodes.filter((n) => {
    if (tier !== "all" && !n.is_subject_root && n.mastery_tier !== tier) return false;
    if (q && !n.name.toLowerCase().includes(q) && !n.subject.toLowerCase().includes(q)) return false;
    return true;
  });
  const ids = new Set(kept.map((n) => n.id));
  const keptEdges = edges.filter(
    (e) => ids.has(typeof e.source === "string" ? e.source : "") && ids.has(typeof e.target === "string" ? e.target : ""),
  );
  return { nodes: kept, edges: keptEdges };
}

/** A concept's completed quizzes, newest first, at most `RECENT_QUIZ_ROWS`.
 *  `GET /api/quiz/attempts` is user-scoped and unfiltered (gaps G2/G3), so the
 *  concept and the completed-status filter both happen here. Subject roots
 *  have no attempts of their own: a course is never a `concept_node_id`. */
export function recentQuizzesFor(attempts: AttemptSummary[] | null, node: GraphNode | null): AttemptSummary[] {
  if (!attempts || !node || node.is_subject_root) return [];
  return attempts
    .filter((a) => a.concept_node_id === node.id && a.status === "completed")
    .sort((a, b) => attemptTime(b) - attemptTime(a))
    .slice(0, RECENT_QUIZ_ROWS);
}

/** A node's mastery as a card shows it (0–1): a concept's own, or for a
 *  course root its concepts' average (as the graph's tooltip does). */
export function cardMastery(node: GraphNode, nodes: GraphNode[]): number {
  if (!node.is_subject_root) return node.mastery_score || 0;
  const own = nodes.filter((n) => !n.is_subject_root && n.subject === node.subject);
  return own.length ? own.reduce((sum, n) => sum + (n.mastery_score || 0), 0) / own.length : 0;
}
