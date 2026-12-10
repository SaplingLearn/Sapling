"use client";

/**
 * Quiz v2's answer row.
 *
 * It is the app's own `ui/AnswerOption`, the row the v1 quiz, the Tutor and
 * the study guide's check blocks draw, so a choice looks and behaves the
 * same wherever a student meets one. Six of the twenty-six types are "pick
 * one of these", which makes it the surface a student meets most. What the
 * house row guarantees is what this one always had to:
 *
 * 1. **Picking does not nudge the text.** The border is there at rest and
 *    when chosen; only its colour and the ring change.
 * 2. **The verdict does not reflow it.** The mark's slot is reserved whether
 *    or not there is a mark in it.
 * 3. **Nothing is signalled by colour alone.** A marked row gets a shape and
 *    a spoken suffix.
 *
 * It is a `<button role="radio">`, so Enter and Space select for free.
 * `disabled` maps to `aria-disabled` rather than the DOM attribute: a
 * marked row must stay focusable and readable, it just stops responding.
 * The roving tab stop belongs to the GROUP, so the caller passes
 * `tabIndex`.
 *
 * `AnswerRow` is for the rows `AnswerOption` cannot draw: a `partial`
 * verdict (it has no such state), a multi-select's checkboxes (it is always
 * a radio), the flaw type's lines (spoken as "Line 2", not "B") and the
 * predict type's tiles (a number over its unit, not a line of text). They
 * wear the house row's own classes (`.answer-option`,
 * `styles/components.css`), so they are the same shape, ring and tints
 * rather than a second look.
 */

import React from "react";

import { AnswerOption, type AnswerState } from "@/components/ui";
import { cn } from "@/lib/cn";

import { VerdictMark } from "./tone";

export type OptionState = AnswerState | "partial";

const CHOSEN: OptionState[] = ["selected", "chosen-wrong", "partial"];

export interface AnswerRowProps {
  /** Which of the house row's looks to wear (`.answer-option--*`). */
  look: AnswerState;
  /** The whole accessible name, verdict included. */
  label: string;
  checked: boolean;
  /** `aria-disabled` only. The caller decides what a click still does. */
  disabled?: boolean;
  onSelect?: () => void;
  /** Roving tab stop, owned by the enclosing group. */
  tabIndex: number;
  /** `data-state`, for the types whose tests and journeys read it. */
  state?: string;
  testid?: string;
  className?: string;
  /** A checkbox where several rows may be chosen. */
  role?: "radio" | "checkbox";
  children: React.ReactNode;
}

/** A radio (or checkbox) in the house answer row's classes, for a row
 *  `AnswerOption` itself cannot draw. */
export function AnswerRow({
  look,
  label,
  checked,
  disabled = false,
  onSelect,
  tabIndex,
  state,
  testid,
  className,
  role = "radio",
  children,
}: AnswerRowProps) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={checked}
      aria-disabled={disabled || undefined}
      aria-label={label}
      tabIndex={tabIndex}
      onClick={onSelect}
      data-state={state}
      data-testid={testid}
      className={cn("answer-option", `answer-option--${look}`, className)}
    >
      {children}
    </button>
  );
}

const MARK: Partial<Record<AnswerState, string>> = {
  correct: "✓",
  "chosen-wrong": "✕",
};

/** The house row's mark slot, reserved whether or not there is a mark in
 *  it. `children` replaces the look's own ✓ or ✕. */
export function AnswerRowMark({
  look,
  className,
  children,
}: {
  look: AnswerState;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <span className={cn("answer-option__mark", className)} aria-hidden="true">
      {children ?? MARK[look]}
    </span>
  );
}

/** What the house row holds: the badge, the text and the mark slot. */
export function AnswerRowBody({
  letter,
  text,
  look,
  mark,
  status,
}: {
  letter: string;
  text: React.ReactNode;
  look: AnswerState;
  mark?: React.ReactNode;
  /** A visible word beside the mark (`.answer-option__status`). Decorative:
   *  the row's accessible name already carries it. */
  status?: string;
}) {
  return (
    <>
      <span className="answer-option__letter label-micro" aria-hidden="true">
        {letter}
      </span>
      <span className="answer-option__text">{text}</span>
      {status && (
        <span className="answer-option__status" aria-hidden="true">
          {status}
        </span>
      )}
      <AnswerRowMark look={look}>{mark}</AnswerRowMark>
    </>
  );
}

export interface OptionRowProps {
  letter: string;
  text: string;
  state: OptionState;
  /** Whether this is the row the student picked. Defaults to what `state`
   *  says; pass it where a pick can also be `correct`, which on its own
   *  only marks the right answer. */
  checked?: boolean;
  /** One of several that may be chosen: a checkbox, not a radio. */
  multi?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  /** Roving tab stop, owned by the enclosing group. */
  tabIndex?: number;
  testid?: string;
}

/** What a marked multi-select row says about itself, aloud and (where it
 *  adds something the mark does not) in a word on the row. A right option
 *  looks the same whether or not the student ticked it, so the row says
 *  which. */
function multiVerdict(state: OptionState, checked: boolean): { suffix: string; status?: string } {
  if (state === "correct") {
    return checked
      ? { suffix: " — correct, you picked it", status: "Picked" }
      : { suffix: " — correct, you missed it", status: "Missed" };
  }
  if (state === "chosen-wrong") return { suffix: " — your pick, incorrect" };
  return { suffix: "" };
}

export function OptionRow({
  letter,
  text,
  state,
  checked = CHOSEN.includes(state),
  multi = false,
  disabled = false,
  onSelect,
  tabIndex,
  testid,
}: OptionRowProps) {
  if (state === "partial") {
    return (
      <AnswerRow
        // The chosen row's ring and tint, in the partial verdict's amber: the
        // house row reads its colour from `--answer-tone`.
        look="selected"
        className="[--answer-tone:var(--warn)]"
        role={multi ? "checkbox" : "radio"}
        label={`${letter}. ${text} — your answer, partly right`}
        checked={checked}
        disabled={disabled}
        onSelect={disabled ? undefined : onSelect}
        tabIndex={tabIndex ?? (checked ? 0 : -1)}
        testid={testid}
      >
        <AnswerRowBody
          letter={letter}
          text={text}
          look="selected"
          mark={<VerdictMark verdict="part" />}
        />
      </AnswerRow>
    );
  }
  if (multi) {
    // `ui/AnswerOption` is always a radio, and "select all that apply" is a
    // set of checkboxes: the same row, announced as what it is.
    const verdict = multiVerdict(state, checked);
    return (
      <AnswerRow
        look={state}
        role="checkbox"
        label={`${letter}. ${text}${verdict.suffix}`}
        checked={checked}
        disabled={disabled}
        onSelect={disabled ? undefined : onSelect}
        tabIndex={tabIndex ?? (checked ? 0 : -1)}
        testid={testid}
      >
        <AnswerRowBody letter={letter} text={text} look={state} status={verdict.status} />
      </AnswerRow>
    );
  }
  return (
    <AnswerOption
      letter={letter}
      text={text}
      state={state}
      checked={checked}
      disabled={disabled}
      onSelect={onSelect}
      tabIndex={tabIndex}
      testid={testid}
    />
  );
}
