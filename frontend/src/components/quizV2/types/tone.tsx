"use client";

/**
 * The one verdict map for all twenty-six types.
 *
 * A marked answer is right, wrong or partly right, and each of those is one
 * house colour wherever it lands: right is `positive`, wrong is
 * `state-struggle`, partly right is `warn`. Every look below is that colour
 * as a border, a tint of it for the ground and a 1px ring inside the border,
 * which is how the house answer row (`.answer-option--*`) marks a choice. So
 * a card in a bucket, a table cell and an option in a list are marked the
 * same way.
 *
 * Nothing is marked by colour alone: a toned surface carries a `VerdictMark`
 * (a check, a cross or a half-filled circle, named for a screen reader) or
 * the verdict's word.
 *
 * The rule every type follows: a tone other than `plain` and `sel` is only
 * ever chosen from a graded `result`. Checking and a first (try again) miss
 * have no result, so they cannot show a mark or an expected value, however
 * the student's answer looks.
 */

import React from "react";

import { cn } from "@/lib/cn";

import type { TypeProps } from "./contract";

export type Verdict = "right" | "wrong" | "part";
export type Tone = "plain" | "sel" | Verdict;

/** A surface: a row, a slot, a piece of the answer. */
export const TONE: Record<Tone, string> = {
  plain: "border-border bg-bg-panel",
  sel: "border-accent bg-accent-soft inset-ring inset-ring-accent",
  right: "border-positive bg-positive/10 inset-ring inset-ring-positive",
  wrong: "border-state-struggle bg-state-struggle/10 inset-ring inset-ring-state-struggle",
  part: "border-warn bg-warn/10 inset-ring inset-ring-warn",
};

/** A text field: the border carries the verdict and the field keeps its own
 *  ground, so what the student typed stays as readable as it was. */
export const FIELD_TONE: Record<Tone, string> = {
  plain: "",
  sel: "border-accent",
  right: "border-positive",
  wrong: "border-state-struggle",
  part: "border-warn",
};

/** The verdict as ink, for the word beside a mark. */
export const INK_TONE: Record<Verdict, string> = {
  right: "text-positive",
  wrong: "text-state-struggle",
  part: "text-warn",
};

/** The verdict as an SVG stroke and fill. */
export const STROKE_TONE: Record<Verdict, string> = {
  right: "stroke-positive",
  wrong: "stroke-state-struggle",
  part: "stroke-warn",
};
export const FILL_TONE: Record<Verdict, string> = {
  right: "fill-positive",
  wrong: "fill-state-struggle",
  part: "fill-warn",
};

/** The verdict as a solid dot: a pin on a track, where a tint would let the
 *  track show through. */
export const DOT_TONE: Record<Verdict, string> = {
  right: "border-positive bg-positive",
  wrong: "border-state-struggle bg-state-struggle",
  part: "border-warn bg-warn",
};

/** The verdict as a prose highlight (a sentence, a span of text). */
export const TEXT_TONE: Record<Verdict, string> = {
  right: "bg-positive/15",
  wrong: "bg-state-struggle/15",
  part: "bg-warn/15",
};

/** The verdict in a word: the mark's accessible name, and what is written
 *  where there is room for a word. */
export const VERDICT_WORD: Record<Verdict, string> = {
  right: "Correct",
  wrong: "Incorrect",
  part: "Partly right",
};

const MARK_FILL: Record<Verdict, string> = {
  right: "bg-positive",
  wrong: "bg-state-struggle",
  // A half-filled circle rather than a third glyph: "some of this", said in
  // a shape.
  part: "border-2 border-warn bg-linear-to-r from-warn from-50% to-bg-panel to-50%",
};

const MARK_GLYPH: Record<Verdict, string> = { right: "✓", wrong: "✕", part: "" };

/**
 * The round mark on a marked answer: the house answer row's own
 * (`.answer-option__mark`, 22px), or a 16px one for a mark inside a line of
 * text.
 */
export function VerdictMark({
  verdict,
  small = false,
  className,
}: {
  verdict: Verdict;
  small?: boolean;
  className?: string;
}) {
  return (
    <span
      role="img"
      aria-label={VERDICT_WORD[verdict]}
      className={cn(
        // `inline-flex`, never `inline-grid`: with the theme's `--spacing-grid`
        // Tailwind reads that name as `inline-size: var(--grid-gap)` too, and
        // the mark comes out a sliver instead of a circle.
        "inline-flex shrink-0 items-center justify-center rounded-full font-bold text-text-on-fill",
        small ? "size-4 text-2xs" : "size-5.5 text-sm",
        MARK_FILL[verdict],
        className,
      )}
    >
      {MARK_GLYPH[verdict]}
    </span>
  );
}

/** The mark's slot, held whether or not there is a mark in it, so a verdict
 *  arriving does not move what is beside it. */
export function MarkSlot({ verdict }: { verdict: Verdict | null }) {
  return (
    <span className="grid size-5.5 shrink-0 place-items-center">
      {verdict && <VerdictMark verdict={verdict} />}
    </span>
  );
}

/** The mark and its word on one line: the verdict of a whole written answer. */
export function VerdictLine({ verdict, testid }: { verdict: Verdict; testid?: string }) {
  return (
    <span
      className={cn("inline-flex items-center gap-1.5 text-sm font-semibold", INK_TONE[verdict])}
      data-testid={testid}
    >
      <VerdictMark verdict={verdict} small />
      <span aria-hidden="true">{VERDICT_WORD[verdict]}</span>
    </span>
  );
}

/** A graded part as a verdict: `true` right, `false` wrong, anything else
 *  undecided. */
export function verdictOfMark(good: boolean | null | undefined): Verdict | null {
  return good === true ? "right" : good === false ? "wrong" : null;
}

/** How the whole answer was marked. An ungraded or skipped answer has no
 *  verdict. */
export function verdictOf(result: TypeProps["result"]): Verdict | null {
  if (!result) return null;
  if (result.outcome === "correct") return "right";
  if (result.outcome === "wrong") return "wrong";
  if (result.outcome === "partial") return "part";
  return null;
}

/**
 * A tone on a house `Button` that is a piece of the student's ANSWER: a card
 * in a bucket, one side of a pair, a block in the sequence.
 *
 * `plain` leaves the ground and border to the button, so its hover is the
 * app's. What it does not take from the button is the disabled look: these
 * are disabled once the answer is locked, and a locked answer keeps its ink,
 * because it is what the student is being marked on and not a control that
 * has become unavailable. (A piece still waiting in a bank IS unavailable
 * once locked or used, and takes the button's own muted look.)
 */
export function answerTone(tone: Tone): string {
  return tone === "plain"
    ? "disabled:cursor-default disabled:border-border disabled:bg-bg-panel disabled:text-text"
    : cn(TONE[tone], "text-text disabled:cursor-default");
}

/** Whether the answer has been graded and its key revealed: the one state in
 *  which a type may draw the right answer. */
export function isFinal(result: TypeProps["result"]): boolean {
  return result !== null && result !== undefined;
}

/**
 * The grader's mark for one part, whichever way it was labelled.
 *
 * The grader names a part by what the student sees it called (the item's
 * text, "Row / Column", a blank's id); older results name it by position.
 * The first label that carries a mark wins.
 */
export function partMark(
  parts: Record<string, boolean> | null | undefined,
  ...labels: string[]
): boolean | undefined {
  if (!parts) return undefined;
  for (const label of labels) {
    const mark = parts[label];
    if (typeof mark === "boolean") return mark;
  }
  return undefined;
}

/**
 * One part's verdict: the grader's own mark for it where there is one, and
 * otherwise the whole answer's where that settles it (an answer marked right
 * or wrong outright is right or wrong in every part). A partly right answer
 * with no part marks leaves its parts undecided. Null until the verdict is
 * final.
 */
export function partVerdict(result: TypeProps["result"], ...labels: string[]): Verdict | null {
  if (!isFinal(result)) return null;
  const marked = verdictOfMark(partMark(result?.parts, ...labels));
  if (marked) return marked;
  const whole = verdictOf(result);
  return whole === "part" ? null : whole;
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
