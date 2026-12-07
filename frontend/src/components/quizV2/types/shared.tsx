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
  columns?: 1 | 2 | 3 | "auto";
  /** The space between options: the simulation's 12 for the plain choice
   *  list (:319). The grouped types keep 16 until their own slice. */
  gap?: 12 | 16;
}

/** How long an option can be and still read as a pair rather than a
 *  paragraph. Measured against the design's own figure frame, whose
 *  longest paired option is "It stops sister chromatids from separating,
 *  so cells stall at metaphase" -- 68 characters, over two lines. */
const PAIRABLE = 72;

/**
 * Whether these options should sit two to a row.
 *
 * The design pairs short options and stacks long ones, and the figure
 * types are only the most obvious case: four one-word answers stacked
 * full-width spend 240px of a 700px question area saying four words, and
 * push whatever comes after them -- a second part, a written answer --
 * under the footer. Pairing them is what keeps the whole question on one
 * screen, which is §3.4's rule.
 *
 * An even count only. An odd option left alone in the first column reads
 * as a fifth choice the student has already been given a reason to treat
 * differently, and the design never draws one.
 */
function pairs(options: string[]): boolean {
  return (
    options.length >= 4 &&
    options.length % 2 === 0 &&
    options.every((option) => option.length <= PAIRABLE && !option.includes("\n"))
  );
}

/**
 * The head row on one part of a multi-part question.
 *
 * The simulation draws it as a baseline-aligned pair 10px apart:
 *
 *   <span 14px/700, #445D22>Part A</span>
 *   <span 16-17px/600, line-height 1.4>{prompt}</span>
 *
 * and the group sits 10px under it. The LABEL is the loud half and it is
 * the brand green, which is the whole point: a case or passage question is
 * several questions stacked on one screen, and this line is the only thing
 * telling a student where one ends and the next begins. Ours was a muted
 * "1." in 13px body text -- quieter than the 15px options beneath it,
 * which inverts the hierarchy the line exists to carry.
 *
 * `text-accent` rather than the literal #445D22: that green is
 * `--brand-forest`, which does not clear AA on every surface this lands
 * on, and `--accent` is the step under it that does (A135, tokens.css).
 *
 * The prompt stays in the UI sans. The display face is for the QUESTION
 * (`QuizV2Session`'s prompt, handoff 4.2); setting its sub-parts in it too
 * would flatten the difference between the question and its parts.
 */
export function PartHeader({ label, prompt }: { label?: string; prompt?: string }) {
  if (!label && !prompt) return null;
  return (
    <div className="flex items-baseline gap-2.5">
      {/* The design type labels nothing -- its parts are named by their
          own prompts ("What will you change?"), and numbering them on top
          of that would be a second ordering to hold. */}
      {label ? (
        <span className="shrink-0 text-base font-bold whitespace-nowrap text-accent">{label}</span>
      ) : null}
      {prompt ? <span className="text-lg leading-[1.4] font-semibold">{prompt}</span> : null}
    </div>
  );
}

/** What a part is called, and what its radiogroup is announced as. One
 *  helper so the two can never drift: a student who sees "Part B" and
 *  hears "Part A" has been told the wrong thing about where they are. */
export function partLabel(index: number): string {
  return `Part ${letterFor(index)}`;
}

/** The same part, spoken. The visible head row is two elements, so a
 *  screen reader would otherwise hear the group announced by its prompt
 *  alone and lose which part it belongs to. */
export function partSpoken(index: number, prompt?: string): string {
  return prompt ? `${partLabel(index)}. ${prompt}` : partLabel(index);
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
  columns = "auto",
  gap = 16,
}: ChoiceGroupProps) {
  const [focus, setFocus] = React.useState(0);
  const twoUp = columns === "auto" ? pairs(options) : columns === 2;
  const prefix = optionTestid ?? `${testid}-option`;

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (locked || options.length === 0) return;
    // Arrows only. The number keys are the wager's (1 / 2 / 3, the key
    // card and `Quiz Simulation.dc.html`:1001), and they are heard on the
    // window: when this group took them too, pressing 2 here chose option
    // B AND wagered "fairly" in the same keystroke.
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
        // 16, against the prototype's 12. Each row sits on a 4px solid
        // shadow, so the gap a student actually sees is 16 minus that --
        // and at 12 the remainder was 8, close enough that four options
        // read as one block of text rather than four keys.
        gap === 12 ? "gap-3" : "gap-4",
        // Two columns are a GRID so both rows share a height: paired
        // options are rarely the same length, and a flex row would leave
        // the shorter one floating against a taller neighbour.
        // Three across is the design type's roles (`session-design-*`).
        columns === 3
          ? "grid grid-cols-3 items-stretch"
          : twoUp ? "grid grid-cols-2 items-stretch" : "flex flex-col",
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
      className="rounded-lg border-[1.5px] border-border bg-bg-subtle px-4 py-3 text-md leading-relaxed text-text"
      data-testid={testid ?? "quiz-v2-stem"}
    >
      {text}
    </div>
  );
}
