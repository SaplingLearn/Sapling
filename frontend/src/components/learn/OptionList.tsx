"use client";
import React, { useRef } from "react";

import { AnswerOption, type AnswerState } from "@/components/ui/AnswerOption";

/** The answer rows' shared look (design Chat.dc.html `.x-opts`): the
 *  AnswerOption tile, a touch tighter and flat. The Quiz's option list wears
 *  it too, so a multiple-choice row looks the same everywhere. */
export const ANSWER_ROWS_CLASS =
  "flex flex-col gap-1.5 [--answer-text-fs:14px] [&_.answer-option]:py-2.5 [&_.answer-option]:pl-2.5 [&_.answer-option]:pr-3.5 [&_.answer-option]:shadow-none";

/** How an answered row reads: the pick stays marked, the rest go quiet. */
export type OptionOutcome = "correct" | "wrong" | null;

function rowState(letter: string, selected: string, answered: boolean, outcome: OptionOutcome, correct: string | null): AnswerState {
  if (!answered) return letter === selected ? "selected" : "default";
  if (letter !== selected) return correct && letter === correct ? "correct" : "muted";
  return outcome === "correct" ? "correct" : outcome === "wrong" ? "chosen-wrong" : "selected";
}

const STATUS: Record<"correct" | "wrong", string> = { correct: "Correct", wrong: "Incorrect" };

/** The served options of an `mc_reason` item, in stored order (A22: the UI
 *  never marks one correct before the grade). A radio group (spec §13 A135)
 *  named by the question (`labelledBy`): one tab stop, the arrow keys move and
 *  choose, Home / End choose the ends. The group carries `data-answer-start`
 *  and hands focus to its tab stop, so a new question focuses it.
 *
 *  `answered`: the record of an answer already sent — every row locked, the
 *  pick marked (✓ "Correct" / ✕ "Incorrect" once graded, else just chosen),
 *  the others muted. */
export function OptionList({
  options,
  selected,
  onSelect,
  testIdPrefix,
  labelledBy,
  disabled,
  answered = false,
  outcome = null,
  correct = null,
}: {
  options: { letter: string; text: string }[];
  selected: string;
  onSelect: (letter: string) => void;
  testIdPrefix: string;
  labelledBy: string;
  disabled?: boolean;
  answered?: boolean;
  outcome?: OptionOutcome;
  /** The key letter, known only once the answer is graded (the graded result's
   *  `correct_option`): on an answered list a row other than the pick that is
   *  the key is marked ✓ "Correct" (design: the right option after a miss). */
  correct?: string | null;
}) {
  const groupRef = useRef<HTMLDivElement>(null);
  const chosen = options.findIndex((o) => o.letter === selected);
  const tabStop = chosen >= 0 ? chosen : 0;
  const locked = disabled || answered;
  const radios = () => groupRef.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [];
  const choose = (index: number) => {
    const last = options.length - 1;
    const i = index < 0 ? last : index > last ? 0 : index;
    onSelect(options[i].letter);
    radios()[i]?.focus();
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (locked || options.length === 0) return;
    const keys: Record<string, number> = {
      ArrowRight: tabStop + 1, ArrowDown: tabStop + 1, ArrowLeft: tabStop - 1, ArrowUp: tabStop - 1, Home: 0, End: options.length - 1,
    };
    if (!(event.key in keys)) return; // Tab, Space and Enter keep their native behaviour
    event.preventDefault();
    choose(keys[event.key]);
  };
  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-labelledby={labelledBy}
      data-testid={`${testIdPrefix}s`}
      data-answer-start=""
      tabIndex={-1}
      onFocus={(e) => {
        if (e.target === e.currentTarget) radios()[tabStop]?.focus();
      }}
      onKeyDown={onKeyDown}
      className={`${ANSWER_ROWS_CLASS} outline-none`}
    >
      {options.map((o, i) => (
        <AnswerOption
          key={o.letter}
          letter={o.letter}
          text={o.text}
          state={rowState(o.letter, selected, answered, outcome, correct)}
          checked={o.letter === selected}
          status={!answered ? undefined : o.letter === selected && outcome ? STATUS[outcome]
            : correct && o.letter === correct ? STATUS.correct : undefined}
          disabled={locked}
          onSelect={() => onSelect(o.letter)}
          tabIndex={i === tabStop ? 0 : -1}
          testid={`${testIdPrefix}-${o.letter}`}
        />
      ))}
    </div>
  );
}
