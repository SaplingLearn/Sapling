/**
 * The mastery tiers' shared vocabulary: their order (strongest first), their
 * colour (the --state-* tokens) and the student-facing words. The Tree, the
 * Tutor's knowledge-map rail and the calendar's event card read it; a
 * surface may word a tier its own way (the Tree's legend says "Learning")
 * but the colours are one set.
 */
import type { GraphNode } from "@/lib/types";

export type MasteryTier = Exclude<GraphNode["mastery_tier"], "subject_root">;

export const TIER_ORDER: readonly MasteryTier[] = ["mastered", "learning", "struggling", "unexplored"];

export const TIER_COLOR: Record<MasteryTier, string> = {
  mastered: "var(--state-mastery)",
  learning: "var(--state-progress)",
  struggling: "var(--state-struggle)",
  unexplored: "var(--state-neutral)",
};

/** The student-facing words (the Tutor's and the calendar's). */
export const TIER_LABEL: Record<MasteryTier, string> = {
  mastered: "Mastered",
  learning: "In progress",
  struggling: "Needs work",
  unexplored: "Not started",
};

/** A node's tier as one of the four (a subject root counts as mastered, as the graph does). */
export const tierOf = (t: GraphNode["mastery_tier"] | null | undefined): MasteryTier =>
  t === "subject_root" ? "mastered" : t && t in TIER_COLOR ? (t as MasteryTier) : "unexplored";
