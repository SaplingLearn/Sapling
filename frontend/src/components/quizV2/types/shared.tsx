"use client";

/**
 * The pieces more than one question type is built from (Phase 3 steps 5–9).
 *
 * Six of the twenty-six are "pick one of these", and eight are "write
 * something". Building each one separately would be eight textareas whose
 * word counters disagree and six radiogroups whose arrow keys behave
 * differently — and a student would feel it as the quiz changing its mind
 * about how it works.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { quizStyles as s } from "../kit";
import { OptionRow, type OptionState } from "./OptionRow";
import { letterFor } from "./contract";

// ── choosing ───────────────────────────────────────────────────────────────

/**
 * The state of one option once the answer is marked.
 *
 * Before Check nothing on screen says which is right — §9.2's rule, and the
 * reason this takes `locked` rather than reading the key whenever it has
 * one.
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
  multi?: boolean;
  locked?: boolean;
  /** The right answer's indices, once the answer is marked.
   *
   *  NOT named `key`: React reserves that prop name and strips it from
   *  props, so a `key={…}` here would silently never arrive and the marked
   *  answer would show nothing. */
  answerKey?: number[] | null;
  label: string;
  testid: string;
  /** Prefix for each option's testid. */
  optionTestid?: string;
  /** Lay the options two to a row (§7.3's figure types).
   *
   *  A question with a chart, a passage or a diagram above it has already
   *  spent most of the column's height on the thing being asked about. The
   *  design answers that by pairing the options rather than stacking them
   *  — the drug-X bar chart frame puts four options in two rows — which is
   *  what keeps the last one above the footer instead of under it. */
  columns?: 1 | 2;
}

/**
 * One list of options, with the keyboard a practised student expects.
 *
 * A roving tab stop (one Tab reaches the group, arrows move inside it), 1–9
 * to pick directly, and — on a single-select — arrows that move the
 * selection with the focus, the way a native radiogroup does. Multi-select
 * arrows move focus ONLY: a multi-select that ticked as it went would make
 * it impossible to pass over an option without choosing it.
 */
export function ChoiceGroup({
  options,
  picked,
  onPick,
  multi = false,
  locked = false,
  answerKey = null,
  label,
  testid,
  optionTestid,
  columns = 1,
}: ChoiceGroupProps) {
  const [focus, setFocus] = React.useState(0);
  const prefix = optionTestid ?? `${testid}-option`;

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (locked || options.length === 0) return;
    const digit = Number(event.key);
    if (Number.isInteger(digit) && digit >= 1 && digit <= options.length) {
      event.preventDefault();
      setFocus(digit - 1);
      onPick(digit - 1);
      return;
    }
    const step =
      event.key === "ArrowDown" || event.key === "ArrowRight"
        ? 1
        : event.key === "ArrowUp" || event.key === "ArrowLeft"
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (focus + step + options.length) % options.length;
    setFocus(next);
    if (!multi) onPick(next);
  };

  return (
    <div
      role={multi ? "group" : "radiogroup"}
      aria-label={label}
      className={cn(
        "gap-3",
        // Two columns are a GRID so both rows share a height: paired
        // options are rarely the same length, and a flex row would leave
        // the shorter one floating against a taller neighbour.
        columns === 2 ? "grid grid-cols-2 items-stretch" : "flex flex-col",
      )}
      onKeyDown={onKeyDown}
      data-testid={testid}
    >
      {options.map((text, index) => (
        <OptionRow
          key={index}
          letter={letterFor(index)}
          text={text}
          state={optionState(index, picked, locked, answerKey)}
          checked={picked.includes(index)}
          disabled={locked}
          onSelect={() => {
            setFocus(index);
            if (!locked) onPick(index);
          }}
          tabIndex={index === focus ? 0 : -1}
          testid={`${prefix}-${index}`}
        />
      ))}
    </div>
  );
}

// ── writing ────────────────────────────────────────────────────────────────

export function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export interface TextAnswerProps {
  value: string;
  onChange: (value: string) => void;
  locked?: boolean;
  label: string;
  testid: string;
  rows?: number;
  /** §4.4: a suggested length. A nudge, never a limit. */
  maxWords?: number | null;
  /**
   * §4.8/§4.11: how many words before Check lights up.
   *
   * Shown as "N more words" rather than silently keeping Check dark — a
   * student staring at a disabled button with no reason given will think
   * the quiz is broken, and some do.
   */
  minWords?: number | null;
  placeholder?: string;
}

export function TextAnswer({
  value,
  onChange,
  locked = false,
  label,
  testid,
  rows = 3,
  maxWords = null,
  minWords = null,
  placeholder,
}: TextAnswerProps) {
  const words = wordCount(value);
  const over = maxWords !== null && words > maxWords;
  const short = minWords !== null && words < minWords && words > 0;
  const noteId = `${testid}-note`;
  const note = short
    ? `${minWords! - words} more word${minWords! - words === 1 ? "" : "s"} before you can check`
    : maxWords !== null
      ? `${words} / ${maxWords} words${over ? " — a bit long, but it will still be marked" : ""}`
      : null;

  return (
    <div className="flex flex-col gap-1.5">
      <textarea
        value={value}
        onChange={(e) => !locked && onChange(e.target.value)}
        disabled={locked}
        rows={rows}
        aria-label={label}
        aria-describedby={note ? noteId : undefined}
        placeholder={placeholder}
        // Raised like everything else a student acts on (the simulation's
        // `isExplain` / `isPredict` boxes): the first build made text the
        // one flat surface in a design of keys, and it read as disabled.
        // `resize-none` because the height is the design's hint about how
        // much to write; a dragged-out box is the student guessing.
        className={cn(
          "w-full resize-none rounded-xl border-[1.5px] bg-bg-panel px-4.5 py-4 text-lg leading-normal text-text outline-none",
          "[--raise:var(--raise-neutral)] placeholder:text-text-muted focus-visible:border-accent",
          over || short ? "border-border-strong" : "border-border",
          s.raised,
        )}
        data-testid={`${testid}-input`}
      />
      {note && (
        <p
          id={noteId}
          // Neither state is an error: one is "not yet", the other is "a bit
          // long". §4 grades the answer, not its length.
          className={cn("text-xs", over || short ? "text-text-dim" : "text-text-muted")}
          data-testid={`${testid}-words`}
        >
          {note}
        </p>
      )}
    </div>
  );
}

// ── a stem above a question ────────────────────────────────────────────────

/**
 * The scenario, case or source a question hangs off (§4.0, §4.7, §4.10).
 *
 * Recessed rather than raised — the one surface in the session that is
 * deliberately NOT a key, because it is the only thing on the screen the
 * student cannot act on. Making it look pressable would have them clicking
 * a paragraph.
 */
export function Stem({ text, testid }: { text: string; testid?: string }) {
  if (!text) return null;
  return (
    <div
      className="rounded-xl border-[1.5px] border-border bg-bg-subtle px-4.5 py-3.5 text-base leading-relaxed text-text"
      data-testid={testid ?? "quiz-v2-stem"}
    >
      {text}
    </div>
  );
}
