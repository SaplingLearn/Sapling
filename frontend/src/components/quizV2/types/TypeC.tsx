"use client";

/**
 * Concept types (Phase 3 step 7; spec §4.11–§4.15):
 * explain, connect, compare, flaw, dialogue.
 *
 * These ask a student to say what they understand rather than to recognise
 * it, which is why most of them are graded by a model (§5.3) — and why the
 * interaction has to be unambiguous. A student who is unsure what the widget
 * wants will write less, and less writing is less evidence.
 *
 * `explain` and `flaw` live here; `connect`, `compare` and `dialogue` are
 * drawn in their own files (`TypeCConnect`, `TypeCCompare`, `TypeCDialogue`)
 * and re-exported, so the registry and the tests keep one import path.
 */

import React from "react";

import type { AnswerState } from "@/components/ui";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, hasText, isIndex } from "./contract";
import { AnswerRow, AnswerRowBody } from "./OptionRow";
import { Part, PartLabel, TypeRoot, optionState, useRovingGroup, wordCount } from "./shared";
import { ModelAnswer, RubricList, WrittenBox, markOf } from "./TypeAText";
import { partMark, verdictOfMark } from "./tone";

export { ConnectQuestion, connectAnswered } from "./TypeCConnect";
export { CompareQuestion, compareAnswered } from "./TypeCCompare";
export {
  DIALOGUE_MAX_TURNS,
  DialogueQuestion,
  dialogueAnswered,
  studentTurns,
  turnsOf,
  type Turn,
} from "./TypeCDialogue";

/** Spec §4.11: an explanation needs three words before Check lights up. */
export const EXPLAIN_MIN_WORDS = 3;

// ── explain (§4.11) ────────────────────────────────────────────────────────

export function ExplainQuestion({ draft, onDraft, locked, result }: TypeProps) {
  return (
    <TypeRoot testid="quiz-v2-explain">
      {/* What to explain is the card's own heading; the box is all that
          goes under it. */}
      <WrittenBox
        value={typeof draft?.text === "string" ? draft.text : ""}
        onChange={(text) => onDraft({ ...asRecord(draft), text })}
        locked={locked}
        label="Your explanation"
        testid="quiz-v2-explain"
        rows={5}
        minWords={EXPLAIN_MIN_WORDS}
        placeholder="In your own words…"
        mark={markOf(result)}
      />
      <RubricList result={result} testid="quiz-v2-explain-rubric" />
      <ModelAnswer result={result} testid="quiz-v2-explain-model" />
    </TypeRoot>
  );
}

export function explainAnswered(draft: Draft): boolean {
  const text = typeof draft?.text === "string" ? draft.text : "";
  return wordCount(text) >= EXPLAIN_MIN_WORDS;
}

// ── flaw (§4.14) ───────────────────────────────────────────────────────────

/** The numbered lines of the student's work: the house answer rows, with the
 *  line's number where a choice has its letter. `AnswerRow` rather than
 *  `ui/AnswerOption` because a line is spoken as "Line 2", and the marked
 *  one as "the wrong line" rather than "correct answer". */
function FlawLines({
  lines,
  picked,
  onPick,
  locked,
  answerKey,
}: {
  lines: string[];
  picked: number | null;
  onPick: (index: number) => void;
  locked: boolean;
  answerKey: number | null;
}) {
  const roving = useRovingGroup({
    count: lines.length,
    disabled: locked,
    start: picked ?? 0,
    onMove: onPick,
  });

  return (
    <div
      role="radiogroup"
      aria-label="Which line is wrong?"
      onKeyDown={roving.onKeyDown}
      className="flex flex-col gap-3"
      data-testid="quiz-v2-flaw-lines"
    >
      {lines.map((text, index) => {
        // Never `partial`: `optionState` only marks from the key.
        const state = optionState(
          index,
          picked === null ? [] : [picked],
          locked,
          answerKey === null ? null : [answerKey],
        ) as AnswerState;
        return (
          <AnswerRow
            key={index}
            look={state}
            state={state}
            checked={picked === index}
            disabled={locked}
            label={`Line ${index + 1}. ${text}${
              state === "correct"
                ? " — the wrong line"
                : state === "chosen-wrong"
                  ? " — your pick, not the wrong line"
                  : ""
            }`}
            tabIndex={roving.tabIndexOf(index)}
            onSelect={() => {
              roving.setFocus(index);
              if (!locked) onPick(index);
            }}
            testid={`quiz-v2-flaw-lines-option-${index}`}
          >
            <AnswerRowBody letter={String(index + 1)} text={text} look={state} />
          </AnswerRow>
        );
      })}
    </div>
  );
}

export function FlawQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const lines = asArray(payload.lines).map((l) => String(l ?? ""));
  const picked = draft?.line;
  const keyLine = result?.key?.wrong_line;
  const hasLine = isIndex(picked);
  const fixId = React.useId();
  // The grader marks the fix on its own ("Fix"); a result without that part
  // marks the box by the whole answer.
  const fixMark = result ? (verdictOfMark(partMark(result.parts, "Fix")) ?? markOf(result)) : null;

  return (
    <TypeRoot testid="quiz-v2-flaw">
      <FlawLines
        lines={lines}
        picked={hasLine ? (picked as number) : null}
        onPick={(index) => onDraft({ ...asRecord(draft), line: index })}
        locked={Boolean(locked)}
        answerKey={isIndex(keyLine) ? (keyLine as number) : null}
      />
      {/* The fix can only be written once a line is picked: §4.14 scores a
          wrong line at 0 whatever the fix says, so asking for the fix first
          invites a paragraph that cannot earn anything. The box is there
          from the start, switched off, so picking a line does not push the
          rest of the card down. */}
      <Part>
        <PartLabel htmlFor={fixId}>Your fix</PartLabel>
        <WrittenBox
          id={fixId}
          value={typeof draft?.fix === "string" ? draft.fix : ""}
          onChange={(fix) => onDraft({ ...asRecord(draft), fix })}
          locked={locked}
          disabled={!hasLine}
          label="Your fix"
          testid="quiz-v2-flaw-fix"
          rows={2}
          counter={false}
          placeholder={hasLine ? "How would you fix it?" : "Choose the wrong line first"}
          mark={fixMark}
        />
      </Part>
      <ModelAnswer result={result} testid="quiz-v2-flaw-model" field="fix_model" label="Model fix" />
    </TypeRoot>
  );
}

export function flawAnswered(draft: Draft): boolean {
  // Both halves. §4.14 gives half marks for the right line with a rejected
  // fix, so there is always something to gain by writing one — but a line
  // with no fix at all cannot earn the other half.
  return isIndex(draft?.line) && hasText(draft?.fix);
}
