"use client";

/**
 * The pieces every question type is built from.
 *
 * Twenty-six types sit in one question card, under one prompt. What makes
 * them read as one screen is that they share the frame around the answer,
 * and this file is that frame:
 *
 * - `TypeRoot`: every renderer's outer element. One column, one gap.
 * - `QuietBox` and `EdgeBox`: the only two inner containers. Quiet (a tint,
 *   no edge) is for material to read: a stem, a passage, a model answer.
 *   Edged is for a region to act in: a drop zone, a board.
 * - `PartLabel`, `Instruction` and `Note`: the three kinds of text a renderer
 *   writes. A label names a part, an instruction is a sentence saying what
 *   to do, a note is a count or a caption.
 * - `ChoiceGroup`: a list of options, which is the house answer row.
 * - `Reveal`: the right answer, shown the same way wherever a type has one
 *   to show that is not a choice.
 *
 * The verdict colours and marks are `tone.tsx`; the written-answer box is
 * `TypeAText`'s `WrittenBox`.
 */

import React from "react";

import { CustomSelect } from "@/components/CustomSelect";
import { cn } from "@/lib/cn";

import { OptionRow, type OptionState } from "./OptionRow";
import { letterFor } from "./contract";
import type { Tone } from "./tone";

// ── the frame ──────────────────────────────────────────────────────────────

/** Every renderer's outer element: a left-aligned column the width of the
 *  card, 16px between its children, no margin or padding of its own. */
export const ROOT = "flex w-full flex-col gap-4";

export interface TypeRootProps {
  testid?: string;
  /** Submitted: nothing responds any more. */
  locked?: boolean;
  /** Graded, with the key revealed. */
  final?: boolean;
  children: React.ReactNode;
}

export function TypeRoot({ testid, locked, final, children }: TypeRootProps) {
  return (
    <div
      className={ROOT}
      data-testid={testid}
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      {children}
    </div>
  );
}

/** Material to read: a stem, a passage, data, a model answer, a reveal. */
export const QUIET_BOX = "rounded-md bg-bg-subtle px-4 py-3";

/** A region to act in that needs an edge: a drop zone, a board. */
export const EDGE_BOX = "rounded-md border border-border bg-bg-panel px-4 py-3";

type BoxProps = React.HTMLAttributes<HTMLDivElement> & { "data-testid"?: string };

/** One thing a student moves or fills that is not a button: a row in an
 *  order, a place for a label. The edge takes its colour from `TONE`. */
export const PIECE_BOX = "flex min-w-0 items-center rounded-md border px-3 py-2 text-base transition-colors";

export function QuietBox({ className, ...rest }: BoxProps) {
  return <div className={cn(QUIET_BOX, className)} {...rest} />;
}

export function EdgeBox({ className, ...rest }: BoxProps) {
  return <div className={cn(EDGE_BOX, className)} {...rest} />;
}

// ── text ───────────────────────────────────────────────────────────────────

/** A label: "Part A", "Because…", "Model answer". The house `label-micro`. */
export function PartLabel({
  children,
  id,
  htmlFor,
  className,
}: {
  children: React.ReactNode;
  id?: string;
  /** Set where the label names a field: it becomes that field's `<label>`. */
  htmlFor?: string;
  className?: string;
}) {
  const look = cn("label-micro m-0", className);
  return htmlFor ? (
    <label id={id} htmlFor={htmlFor} className={look}>
      {children}
    </label>
  ) : (
    <p id={id} className={look}>
      {children}
    </p>
  );
}

/**
 * What is in the student's hand, said to a screen reader.
 *
 * It goes inside the instruction line and is not drawn: the sentence a
 * student reads stays the same while a piece is held, so nothing under it
 * moves, and the piece itself lights up for anyone who can see it.
 */
export function Held({ children }: { children: React.ReactNode }) {
  return (
    <span className="sr-only" role="status">
      {children}
    </span>
  );
}

/** A sentence saying what to do, or a statement to judge. */
export function Instruction({
  children,
  id,
  testid,
  className,
}: {
  children: React.ReactNode;
  id?: string;
  testid?: string;
  className?: string;
}) {
  return (
    <p id={id} className={cn("m-0 text-base text-text", className)} data-testid={testid}>
      {children}
    </p>
  );
}

/** A count or a caption under a control (the house `QuestionNote`'s type). */
export function Note({
  children,
  id,
  testid,
  className,
}: {
  children: React.ReactNode;
  id?: string;
  testid?: string;
  className?: string;
}) {
  return (
    <p id={id} className={cn("m-0 text-sm leading-normal text-text-muted", className)} data-testid={testid}>
      {children}
    </p>
  );
}

// ── parts ──────────────────────────────────────────────────────────────────

/**
 * The head of one part of a multi-part question: its label, then what it
 * asks.
 *
 * A case or passage question is several questions stacked in one card, and
 * this is the only thing telling a student where one ends and the next
 * begins. The design type labels nothing: its parts are named by their own
 * prompts ("What will you change?"), and numbering them on top of that
 * would be a second ordering to hold.
 */
export function PartHeader({ label, prompt }: { label?: string; prompt?: string }) {
  if (!label && !prompt) return null;
  return (
    <div className="flex flex-col gap-1">
      {label ? <PartLabel>{label}</PartLabel> : null}
      {prompt ? <Instruction>{prompt}</Instruction> : null}
    </div>
  );
}

/** One part: its head and its control, 8px apart. */
export function Part({ children, testid }: { children: React.ReactNode; testid?: string }) {
  return (
    <div className="flex flex-col gap-2" data-testid={testid}>
      {children}
    </div>
  );
}

/** What a part is called, and what its radiogroup is announced as. One
 *  helper so the two can never drift: a student who sees "Part B" and
 *  hears "Part A" has been told the wrong thing about where they are. */
export function partLabel(index: number): string {
  return `Part ${letterFor(index)}`;
}

/** The same part, spoken. The visible head is two elements, so a screen
 *  reader would otherwise hear the group announced by its prompt alone and
 *  lose which part it belongs to. */
export function partSpoken(index: number, prompt?: string): string {
  return prompt ? `${partLabel(index)}. ${prompt}` : partLabel(index);
}

// ── the roving group ───────────────────────────────────────────────────────

const ROVING_ITEM = '[role="radio"], [role="checkbox"]';

const KEY_STEP: Record<string, number> = {
  ArrowDown: 1,
  ArrowRight: 1,
  ArrowUp: -1,
  ArrowLeft: -1,
};

/**
 * One tab stop for a group of radios or checkboxes, and the arrow keys
 * inside it.
 *
 * Tab reaches the group once; the arrows (and Home and End) move between
 * its items, taking the keyboard focus with them. `onMove` is called with
 * the item arrived at, which is how a single-select follows the focus the
 * way a native radiogroup does. A multi-select passes no `onMove`: one that
 * ticked as it went would make it impossible to pass over an option
 * without choosing it.
 *
 * Arrows only. The number keys belong to the session (the wager), and are
 * heard on the window.
 */
export function useRovingGroup({
  count,
  disabled = false,
  start = 0,
  onMove,
}: {
  count: number;
  disabled?: boolean;
  /** The item that holds the tab stop before any key is pressed. */
  start?: number;
  onMove?: (index: number) => void;
}) {
  const [focus, setFocus] = React.useState(start);
  const at = Math.min(Math.max(focus, 0), Math.max(0, count - 1));

  const onKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (disabled || count === 0) return;
    const step = KEY_STEP[event.key];
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? count - 1
          : step
            ? (at + step + count) % count
            : null;
    if (next === null) return;
    event.preventDefault();
    setFocus(next);
    event.currentTarget.querySelectorAll<HTMLElement>(ROVING_ITEM)[next]?.focus();
    onMove?.(next);
  };

  return {
    onKeyDown,
    /** Call when an item is clicked, so the tab stop follows the pointer. */
    setFocus,
    tabIndexOf: (index: number) => (index === at ? 0 : -1),
  };
}

// ── choosing ───────────────────────────────────────────────────────────────

/**
 * The state of one option once the answer is marked.
 *
 * Before Check nothing on screen says which is right, which is why this
 * takes `locked` rather than reading the key whenever it has one.
 */
export function optionState(
  index: number,
  picked: number[],
  locked: boolean,
  key: number[] | null,
): OptionState {
  const chosen = picked.includes(index);
  if (!locked || key === null) return chosen ? "selected" : "default";
  if (key.includes(index)) return "correct";
  return chosen ? "chosen-wrong" : "muted";
}

export interface ChoiceGroupProps {
  options: string[];
  /** Indices the student has picked. */
  picked: number[];
  onPick: (index: number) => void;
  /** Several may be chosen: the rows are checkboxes. */
  multi?: boolean;
  locked?: boolean;
  /** The right answer's indices, once the answer is marked.
   *
   *  NOT named `key`: React reserves that prop name and strips it from
   *  props, so a `key={…}` here would silently never arrive and the marked
   *  answer would show nothing. */
  answerKey?: number[] | null;
  /** The group's accessible name. */
  label: string;
  /** The id of visible text that names the group instead, so it is said
   *  once and not twice. */
  labelledBy?: string;
  testid: string;
  /** Prefix for each option's testid. */
  optionTestid?: string;
  /** The most options that may sit side by side where the card is wide
   *  enough. The card's width decides, not the viewport's: on a phone every
   *  list is one column. It is a ceiling, not an order: only short options
   *  share a row (`acrossFor`), and a list of sentences is one column
   *  whatever is asked for. `auto` pairs four or more short options. */
  columns?: 1 | 2 | 3 | "auto";
}

/**
 * How long an option can be and still sit on one line of its column, by how
 * many columns there are. The card is 686px inside, so a column of three
 * leaves an option's words about 118px and a column of two about 230px, at
 * 8px a character. Longer than that it wraps, and three wrapped options
 * across were a row of three-line fragments to read down and then along.
 */
const ONE_LINE: Record<2 | 3, number> = { 2: 28, 3: 14 };

/**
 * How many of these options sit side by side, at most `most`.
 *
 * Only short options share a row: sentences stack in one column. And only
 * in full rows: an option left alone on the last row reads as a choice the
 * student has been given a reason to treat differently.
 */
export function acrossFor(options: string[], most: 1 | 2 | 3): 1 | 2 | 3 {
  for (const across of [3, 2] as const) {
    if (
      across <= most &&
      options.length >= across &&
      options.length % across === 0 &&
      options.every((option) => option.length <= ONE_LINE[across] && !option.includes("\n"))
    ) {
      return across;
    }
  }
  return 1;
}

/**
 * `auto`: four or more short options pair up. Four one-word answers stacked
 * full-width spend most of the card saying four words; two or three are a
 * short list either way and stay one.
 */
function autoAcross(options: string[]): 1 | 2 | 3 {
  return options.length >= 4 ? acrossFor(options, 2) : 1;
}

/** A grid in every case, so rows that share a line share a height. The
 *  breakpoints are the CARD's (container queries): two across from 512px,
 *  three from 672px. */
const COLUMNS = {
  1: "grid-cols-1",
  2: "grid-cols-1 @lg:grid-cols-2",
  3: "grid-cols-1 @2xl:grid-cols-3",
} as const;

/**
 * One list of options: the house answer row, 12px apart, with the keyboard
 * a practised student expects.
 *
 * One Tab reaches the group and the arrows move inside it. On a
 * single-select the selection moves with the focus, as a native radiogroup
 * does; on a multi-select the arrows only move, and Space or Enter ticks.
 */
export function ChoiceGroup({
  options,
  picked,
  onPick,
  multi = false,
  locked = false,
  answerKey = null,
  label,
  labelledBy,
  testid,
  optionTestid,
  columns = "auto",
}: ChoiceGroupProps) {
  const roving = useRovingGroup({
    count: options.length,
    disabled: locked,
    start: picked[0] ?? 0,
    onMove: multi ? undefined : onPick,
  });
  const across = columns === "auto" ? autoAcross(options) : acrossFor(options, columns);
  const prefix = optionTestid ?? `${testid}-option`;

  return (
    <div className="@container w-full">
      <div
        role={multi ? "group" : "radiogroup"}
        aria-label={labelledBy ? undefined : label}
        aria-labelledby={labelledBy}
        className={cn("grid items-stretch gap-3", COLUMNS[across])}
        onKeyDown={roving.onKeyDown}
        data-testid={testid}
      >
        {options.map((text, index) => (
          <OptionRow
            key={index}
            letter={letterFor(index)}
            text={text}
            state={optionState(index, picked, locked, answerKey)}
            checked={picked.includes(index)}
            multi={multi}
            disabled={locked}
            onSelect={() => {
              roving.setFocus(index);
              if (!locked) onPick(index);
            }}
            tabIndex={roving.tabIndexOf(index)}
            testid={`${prefix}-${index}`}
          />
        ))}
      </div>
    </div>
  );
}

// ── the right answer ───────────────────────────────────────────────────────

/**
 * The right answer, in place, once the verdict is final.
 *
 * Choices show it on the option rows themselves. Every other type shows it
 * here: one quiet box, one label, at the foot of the renderer, so it never
 * moves the answer the student is looking at.
 */
export function Reveal({
  label = "Correct answer",
  testid,
  children,
}: {
  label?: string;
  testid?: string;
  children: React.ReactNode;
}) {
  return (
    <QuietBox className="flex flex-col gap-1" data-testid={testid}>
      <PartLabel>{label}</PartLabel>
      <div className="text-base leading-normal text-text">{children}</div>
    </QuietBox>
  );
}

/** A reveal that is a list: one line per part. */
export function RevealList({ children, ordered = false }: { children: React.ReactNode; ordered?: boolean }) {
  const List = ordered ? "ol" : "ul";
  return (
    <List className={cn("m-0 flex flex-col gap-1 p-0", ordered ? "list-inside list-decimal" : "list-none")}>
      {children}
    </List>
  );
}

// ── small parts ────────────────────────────────────────────────────────────

/** The verdict on the house select. `CustomSelect` draws its own button, so
 *  the tone reaches it from the wrapper it does take a class on. */
const SELECT_TONE: Record<Tone, string> = {
  plain: "",
  sel: "[&>button]:border-accent",
  right: "[&>button]:border-positive [&>button]:bg-positive/10",
  wrong: "[&>button]:border-state-struggle [&>button]:bg-state-struggle/10",
  part: "[&>button]:border-warn [&>button]:bg-warn/10",
};

/**
 * A short list to choose one of, inside an answer (a table cell, a unit):
 * the house `CustomSelect`.
 *
 * Once the answer is submitted the select stops opening, and what was chosen
 * keeps its ink: it is the answer being marked, not a control that has
 * become unavailable.
 */
export function AnswerSelect({
  value,
  options,
  onChange,
  label,
  placeholder,
  locked = false,
  tone = "plain",
  className,
  testid,
}: {
  /** The chosen option's value, or "" for none yet. */
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
  locked?: boolean;
  tone?: Tone;
  className?: string;
  testid: string;
}) {
  return (
    <CustomSelect
      value={value}
      options={options}
      onChange={(next) => !locked && onChange(next)}
      placeholder={placeholder}
      ariaLabel={label}
      disabled={locked}
      className={cn(
        // The inline field's height (`INLINE_FIELD`, 36px), so a select and
        // the field beside it are one height exactly.
        "[&>button]:h-9",
        SELECT_TONE[tone],
        value !== "" && "[&>button:disabled]:cursor-default [&>button:disabled]:text-text",
        className,
      )}
      testId={testid}
    />
  );
}

/**
 * A stretch of prose that can be chosen: a sentence to cite, a span to
 * highlight.
 *
 * A `span` with a button's role rather than a `<button>`: a button is laid
 * out as one box, so a long sentence would stop wrapping with the text
 * around it. Enter and Space toggle it, as they would a button.
 */
export function InlineToggle({
  pressed,
  disabled = false,
  onToggle,
  className,
  testid,
  state,
  children,
}: {
  pressed: boolean;
  disabled?: boolean;
  onToggle: () => void;
  className?: string;
  testid?: string;
  /** `data-state`, for the types whose tests and journeys read it. */
  state?: string;
  children: React.ReactNode;
}) {
  return (
    <span
      role="button"
      tabIndex={disabled ? -1 : 0}
      onClick={() => !disabled && onToggle()}
      onKeyDown={(event) => {
        if (disabled || (event.key !== "Enter" && event.key !== " ")) return;
        event.preventDefault();
        onToggle();
      }}
      aria-pressed={pressed}
      aria-disabled={disabled || undefined}
      data-state={state}
      className={cn(
        // Inline, so the highlight hugs each line of a wrapped sentence.
        "rounded-xs px-1 py-0.5 box-decoration-clone transition-colors",
        "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent",
        disabled ? "cursor-default" : "cursor-pointer",
        className,
      )}
      data-testid={testid}
    >
      {children}
    </span>
  );
}

/** The six-dot grab handle on a draggable row. */
export function DragHandle() {
  return (
    <svg
      width="8"
      height="14"
      viewBox="0 0 8 14"
      fill="currentColor"
      aria-hidden="true"
      className="shrink-0 text-text-muted"
    >
      {[2, 7, 12].map((cy) => (
        <React.Fragment key={cy}>
          <circle cx="1.5" cy={cy} r="1.5" />
          <circle cx="6.5" cy={cy} r="1.5" />
        </React.Fragment>
      ))}
    </svg>
  );
}

/** The numbered square before an ordered row: the house answer row's key
 *  cap (`.answer-option__letter`), with a number where a choice has its
 *  letter. */
export function Ordinal({ n }: { n: number }) {
  return (
    <span className="grid size-7 shrink-0 place-items-center rounded-sm border border-b-2 border-border-strong bg-bg text-md font-medium text-text-dim">
      {n}
    </span>
  );
}

// ── writing ────────────────────────────────────────────────────────────────

export function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}
