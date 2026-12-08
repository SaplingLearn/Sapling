/**
 * The surface tones the visual and calculate types share: plain, chosen,
 * right, wrong and partly right.
 *
 * One map for eleven types, so a marked answer is the same green or coral
 * wherever it lands, and so "which tone is this?" is decided in one place
 * rather than eleven. They are the house answer row's tones
 * (`.answer-option--*`, `styles/components.css`): a 1px border in the
 * tone, a tint of it for the ground and a 1px ring inside the border, so a
 * card in a bucket and an option in a list are marked the same way. Each
 * also sets `--raise` for `quizStyles.raisedSm`.
 *
 * The rule every type follows with it: a tone other than `plain` and `sel`
 * is only ever chosen from a graded `result`. Checking and the first
 * (try again) attempt have no result, so they cannot show a mark, a ghost or
 * an expected value, however the student's answer looks.
 */

import type { TypeProps } from "./contract";

export type Tone = "plain" | "sel" | "right" | "wrong" | "part";

/** The same tones without the raise, for a surface that cannot show a shadow
 *  (a slot inside an SVG foreignObject, which clips it). */
export const TONE_FLAT: Record<Tone, string> = {
  plain: "border-border bg-bg-panel",
  sel: "border-accent bg-accent-soft inset-ring inset-ring-accent",
  right: "border-positive bg-quiz-right inset-ring inset-ring-positive",
  wrong: "border-state-struggle bg-quiz-wrong inset-ring inset-ring-state-struggle",
  part: "border-warn bg-quiz-part inset-ring inset-ring-warn",
};

export const TONE: Record<Tone, string> = {
  plain: `${TONE_FLAT.plain} [--raise:var(--raise-neutral)]`,
  sel: `${TONE_FLAT.sel} [--raise:var(--sap-300)]`,
  right: `${TONE_FLAT.right} [--raise:var(--quiz-right-raise)]`,
  wrong: `${TONE_FLAT.wrong} [--raise:var(--quiz-wrong-raise)]`,
  part: `${TONE_FLAT.part} [--raise:var(--quiz-part-raise)]`,
};

/**
 * A tone on a house `Button` that is a piece of the student's ANSWER: a card
 * in a bucket, a block in the sequence, one side of a pair.
 *
 * `plain` leaves the ground and border to the button, so its hover is the
 * app's. What it does not take from the button is the disabled look. These
 * are disabled once the answer is locked, and a locked answer keeps its
 * ink: it is what the student is being marked on, not a control that has
 * become unavailable. (A piece still waiting in a bank IS unavailable once
 * locked or used, and takes the button's own disabled look.)
 */
export function answerTone(tone: Tone): string {
  return tone === "plain"
    ? "disabled:cursor-default disabled:border-border disabled:bg-bg-panel disabled:text-text [--raise:var(--raise-neutral)]"
    : `${TONE[tone]} text-text disabled:cursor-default`;
}

/** The raise hook for a plain house `Button`, which draws itself. */
export const RAISE_PLAIN = "[--raise:var(--raise-neutral)]";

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
