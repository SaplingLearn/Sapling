/**
 * The surface tones the visual and calculate types share
 * (`Quiz Simulation.dc.html`'s `T` table: plain / sel / right / wrong / part).
 *
 * One map for eleven types, so a marked answer is the same green or coral
 * wherever it lands, and so "which tone is this?" is decided in one place
 * rather than eleven. The classes set `--raise` for `quizStyles.raisedSm`
 * (which draws the solid 4px shadow) and the border and ground of the key.
 *
 * The rule every type follows with it: a tone other than `plain` and `sel`
 * is only ever chosen from a graded `result`. Checking and the first
 * (try again) attempt have no result, so they cannot show a mark, a ghost or
 * an expected value, however the student's answer looks.
 */

import type { TypeProps } from "./contract";

export type Tone = "plain" | "sel" | "right" | "wrong" | "part";

export const TONE: Record<Tone, string> = {
  plain: "border-border bg-bg-panel [--raise:var(--raise-neutral)]",
  sel: "border-brand-forest-bright bg-accent-soft [--raise:var(--sap-300)]",
  right: "border-positive bg-quiz-right [--raise:var(--quiz-right-raise)]",
  wrong: "border-state-struggle bg-quiz-wrong [--raise:var(--quiz-wrong-raise)]",
  part: "border-warn bg-quiz-part [--raise:var(--quiz-part-raise)]",
};

/** The same tones without the raise, for a surface that cannot show a shadow
 *  (a slot inside an SVG foreignObject, which clips it). */
export const TONE_FLAT: Record<Tone, string> = {
  plain: "border-border bg-bg-panel",
  sel: "border-brand-forest-bright bg-accent-soft",
  right: "border-positive bg-quiz-right",
  wrong: "border-state-struggle bg-quiz-wrong",
  part: "border-warn bg-quiz-part",
};

/** Whether the answer has been graded and its key revealed: the one state in
 *  which a type may draw the right answer. */
export function isFinal(result: TypeProps["result"]): boolean {
  return result !== null && result !== undefined;
}

/** A list of indices out of a key field, or `null` when the key does not
 *  carry one (an old session, a key shape this build does not know). */
export function keyIndices(value: unknown): number[] | null {
  if (!Array.isArray(value)) return null;
  return value.every((n) => typeof n === "number" && Number.isInteger(n)) ? (value as number[]) : null;
}

/** The sorted markers' ranks: where each marker lands when the markers are
 *  ordered by position, lowest first. Ties keep the order they were listed in,
 *  so two markers dropped on the same spot never swap places between renders. */
export function ranksOf(positions: number[]): number[] {
  const order = positions
    .map((value, marker) => [value, marker] as const)
    .sort((a, b) => a[0] - b[0] || a[1] - b[1])
    .map(([, marker]) => marker);
  const rank: number[] = [];
  order.forEach((marker, place) => {
    rank[marker] = place;
  });
  return rank;
}
