"use client";

/**
 * Quiz v2's answer row (`Quiz Simulation.dc.html`, the `isChoice` block).
 *
 * Its own rather than `ui/AnswerOption`, which the v1 quiz, the Tutor and
 * the study guide's check blocks all render: that row signals selection
 * with a 2px left bar on a flat surface, and restyling it to this design
 * would restyle three other features. Six of the twenty-six types are
 * "pick one of these", so this is the surface a student meets most, and it
 * is the one the design is most specific about.
 *
 * Three things it has to guarantee, all of them about not moving:
 *
 * 1. **Picking must not nudge the text.** The row is bordered at rest and
 *    when chosen — only the colour and the raise change.
 * 2. **The verdict must not reflow it.** The mark's 24px slot is reserved
 *    whether or not there is a mark in it.
 * 3. **Nothing is signalled by colour alone.** A marked row gets a shape
 *    (check, cross, half-circle) and a spoken suffix, so it survives being
 *    read quickly and being read by someone who cannot separate the green
 *    from the red.
 *
 * It is a `<button role="radio">`, so Enter and Space select for free.
 * `disabled` maps to `aria-disabled` rather than the DOM attribute: a
 * marked row must stay focusable and readable, it just stops responding.
 * The roving tab stop belongs to the GROUP, so the caller passes
 * `tabIndex`.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { VerdictBadge, quizStyles as s } from "../kit";

export type OptionState = "default" | "selected" | "correct" | "chosen-wrong" | "partial" | "muted";

const SUFFIX: Partial<Record<OptionState, string>> = {
  correct: " — correct answer",
  "chosen-wrong": " — your answer, incorrect",
  partial: " — your answer, partly right",
};

/** The surface: ground, border and the solid shadow it sits on. */
const SURFACE: Record<OptionState, string> = {
  default: "bg-bg-panel border-border [--raise:var(--raise-neutral)]",
  selected: "bg-accent-soft border-brand-forest-bright [--raise:var(--sap-300)]",
  correct: "bg-quiz-right border-positive [--raise:var(--quiz-right-raise)]",
  "chosen-wrong": "bg-quiz-wrong border-state-struggle [--raise:var(--quiz-wrong-raise)]",
  partial: "bg-quiz-part border-warn [--raise:var(--quiz-part-raise)]",
  // Not greyed to illegibility: an option the student did not choose is
  // still one they have to read to understand why it was not the answer.
  // Not dimmed: the simulation leaves the rows nobody chose exactly as
  // they were (`T.plain`), so the marked ones stand out by their colour.
  muted: "bg-bg-panel border-border [--raise:var(--raise-neutral)]",
};

/** The 20px dial. Chosen fills it with a thick ring in the verdict's own
 *  colour, which is what makes "this is the one I picked" survive the row
 *  also being marked right or wrong. */
const DIAL: Record<OptionState, string> = {
  default: "border border-border-strong",
  selected: "border-6 border-brand-forest-bright",
  correct: "border-6 border-positive",
  "chosen-wrong": "border-6 border-state-struggle",
  partial: "border-6 border-warn",
  muted: "border border-border-strong",
};

const CHOSEN: OptionState[] = ["selected", "chosen-wrong", "partial"];

export interface OptionRowProps {
  letter: string;
  text: React.ReactNode;
  state: OptionState;
  /** Whether this is the row the student picked. Defaults to what `state`
   *  says; pass it where a pick can also be `correct`, which on its own
   *  only marks the right answer. */
  checked?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  /** Roving tab stop, owned by the enclosing group. */
  tabIndex?: number;
  testid?: string;
  className?: string;
}

export function OptionRow({
  letter,
  text,
  state,
  checked = CHOSEN.includes(state),
  disabled = false,
  onSelect,
  tabIndex,
  testid,
  className,
}: OptionRowProps) {
  const verdict =
    state === "correct"
      ? "correct"
      : state === "chosen-wrong"
        ? "wrong"
        : state === "partial"
          ? "partial"
          : null;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      aria-label={`${letter}. ${typeof text === "string" ? text : ""}${SUFFIX[state] ?? ""}`}
      tabIndex={tabIndex ?? (checked ? 0 : -1)}
      onClick={() => {
        if (disabled) return;
        onSelect?.();
      }}
      data-testid={testid}
      className={cn(
        // The handoff's own COMPACT row: `min-height:48px;padding:9px 14px;
        // gap:12px;font-size:15px` ("Quiz Simulation.dc.html"). It draws
        // this question at three densities -- 60, 54 and 48 -- and 48 is
        // the one for a screen with a second part under the options. The
        // radius stays 14 at all three, so it is a constant here, not a
        // ratio of the height.
        "flex min-h-12 items-center gap-3 rounded-quiz border px-3.5 py-[9px] text-left",
        SURFACE[state],
        s.raisedSm,
        // Up 1px while it is the pick, on the same 4px shadow (`o.lift`,
        // :1504); not the 2px/6px lift the smaller chips take.
        checked && !disabled && "-translate-y-px",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className={cn("size-5 shrink-0 rounded-full bg-bg-panel transition-[border]", DIAL[state])}
      />
      {/* 15px, the label size on the handoff's own compact row. Written
          as a literal because the type scale runs 14 then 16 and has no
          name for it. */}
      <span className="min-w-0 flex-1 text-[15px] leading-snug">
        {text}
      </span>
      {/* Reserved whether or not there is a mark: revealing the verdict
          must not reflow the row under the student's eye. */}
      <span className="grid size-6 shrink-0 place-items-center">
        {verdict && <VerdictBadge verdict={verdict} size={24} />}
      </span>
    </button>
  );
}
