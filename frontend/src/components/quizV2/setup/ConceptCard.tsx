/**
 * A concept's mastery tier and its flag, in words.
 *
 * Two things the quiz says about a concept, and they must not be confused:
 * the mastery TIER (Mastered, Learning, Struggling, New) and the FLAG (weak
 * point, going stale, ready to learn). A flag is not a fifth tier: it is a
 * reason to pick this concept today.
 *
 * The file keeps the name of the Setup card it was written for, which is
 * gone; the quiz home's concept list and the session's concept chip both
 * read a concept's tier here.
 */

import { tierFor } from "@/lib/graph/nodeStyle";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

export type Tier = "mastered" | "learning" | "struggling" | "new";

/**
 * The app's own bands (`tierFor`: 0.95 / 0.3 / 0.1), not a copy of them:
 * `shown_mastery` is the number the knowledge map and the quiz summary band,
 * so a concept is in the same tier here as it is there. The quiz calls the
 * lowest one "new".
 */
export function tierOf(mastery: number): Tier {
  const tier = tierFor(mastery);
  return tier === "unexplored" ? "new" : tier;
}

export const TIER_LABEL: Record<Tier, string> = {
  mastered: "Mastered",
  learning: "Learning",
  struggling: "Struggling",
  new: "New",
};

/** The tier's colour as a VALUE rather than a class, for the places that
 *  paint one dot at a runtime colour (the session's concept chip). */
export const CONCEPT_DOT: Record<Tier, string> = {
  mastered: "var(--state-mastery)",
  learning: "var(--state-progress)",
  struggling: "var(--state-struggle)",
  new: "var(--state-neutral)",
};

export interface ConceptFlag {
  label: "Weak point" | "Going stale" | "Ready to learn";
}

/**
 * The one flag worth showing, in the order that decides what to study.
 *
 * A concept can be several of these at once. Showing them all would turn a
 * row into a list; showing the most urgent is the decision the student is
 * actually making.
 */
export function flagOf(tile: QuizV2ConceptTile): ConceptFlag | null {
  if (tile.misconception) return { label: "Weak point" };
  if (tile.stale) return { label: "Going stale" };
  if (tile.mastery === 0) return { label: "Ready to learn" };
  return null;
}
