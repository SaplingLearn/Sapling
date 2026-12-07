/**
 * The Study hub's progress update after a quiz (read-log §8.6): when each
 * part starts, and the labels it shows. Pure, so the clock in
 * `useHubDelta.ts` and the parts that draw agree on one set of numbers.
 */

import { tierFor } from "@/lib/graph/nodeStyle";
import type { QuizV2MasteryChange } from "@/lib/quizV2/types";
import type { Status } from "../studyModel";

/** The daily-goal minutes begin to count. */
export const DAILY_AT_MS = 300;
/** The finished session slides in as Recent activity's first row. */
export const ACTIVITY_AT_MS = 600;
/** The first concept starts; the rest follow `conceptStaggerMs` apart. */
export const CONCEPTS_AT_MS = 900;
/** The last concept's bar needs this long to settle (`width 1.2s`). */
export const CONCEPT_SETTLE_MS = 1200;
/** The whole sequence stays under this (the brief's 3 seconds). */
const BUDGET_MS = 2800;

/** 250ms apart, tightened only when many concepts would run past the budget. */
export function conceptStaggerMs(count: number): number {
  if (count <= 1) return 250;
  return Math.min(250, Math.floor((BUDGET_MS - CONCEPTS_AT_MS - CONCEPT_SETTLE_MS) / (count - 1)));
}

/** When concept `index` (in session order) starts. */
export const conceptAtMs = (index: number, count: number): number =>
  CONCEPTS_AT_MS + index * conceptStaggerMs(count);

/** When the whole update is over. */
export const endAtMs = (count: number): number =>
  Math.max(ACTIVITY_AT_MS, count > 0 ? conceptAtMs(count - 1, count) + CONCEPT_SETTLE_MS : DAILY_AT_MS) + 100;

export interface ConceptMove {
  /** Whole percentage points, signed. */
  points: number;
  kind: "gain" | "loss" | "steady";
  beforePct: number;
  afterPct: number;
  /** Crossed into a higher tier. */
  leveledUp: boolean;
}

const pct = (v: number) => Math.round(Math.max(0, Math.min(1, v)) * 100);
const RANK = { unexplored: 0, struggling: 1, learning: 2, mastered: 3 } as const;

export function conceptMove(change: QuizV2MasteryChange): ConceptMove {
  const beforePct = pct(change.before);
  const afterPct = pct(change.after);
  const points = afterPct - beforePct;
  return {
    points,
    kind: points > 0 ? "gain" : points < 0 ? "loss" : "steady",
    beforePct,
    afterPct,
    leveledUp: RANK[tierFor(change.after)] > RANK[tierFor(change.before)],
  };
}

/** The hub's status word for a mastery 0..1, by the one score-to-tier map. */
export function statusAt(mastery: number): Status {
  const tier = tierFor(mastery);
  return tier === "mastered" ? "mastered" : tier === "learning" ? "progress" : tier === "struggling" ? "review" : "new";
}

/** "+14%" and "−6%" (a true minus sign, as Recent activity writes it); a
 *  quiet "Steady" for no change. */
export const chipLabel = (move: ConceptMove): string =>
  move.kind === "steady" ? "Steady" : `${move.points > 0 ? "+" : "−"}${Math.abs(move.points)}%`;
