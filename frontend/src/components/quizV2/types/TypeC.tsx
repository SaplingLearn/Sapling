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

import { cn } from "@/lib/cn";

import { VerdictBadge } from "../kit";
import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, hasText, isIndex } from "./contract";
import { optionState, wordCount } from "./shared";
import { RubricList, WrittenBox, markOf } from "./TypeAText";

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

export function ExplainQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-explain">
      {payload.prompt ? <p className="text-base text-text">{String(payload.prompt)}</p> : null}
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
    </div>
  );
}

export function explainAnswered(draft: Draft): boolean {
  const text = typeof draft?.text === "string" ? draft.text : "";
  return wordCount(text) >= EXPLAIN_MIN_WORDS;
}

// ── flaw (§4.14) ───────────────────────────────────────────────────────────

const LINE_LOOK = {
  default: "bg-bg-panel",
  selected: "bg-accent-soft",
  correct: "bg-quiz-right",
  "chosen-wrong": "bg-quiz-wrong",
  partial: "bg-quiz-part",
  muted: "bg-bg-panel",
} as const;

/** The numbered lines of the student's work, one card, one row per line. */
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
  const [focus, setFocus] = React.useState(0);
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (locked || lines.length === 0) return;
    const step =
      event.key === "ArrowDown" || event.key === "ArrowRight"
        ? 1
        : event.key === "ArrowUp" || event.key === "ArrowLeft"
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (focus + step + lines.length) % lines.length;
    setFocus(next);
    onPick(next);
  };

  return (
    <div
      role="radiogroup"
      aria-label="Which line is wrong?"
      onKeyDown={onKeyDown}
      className="overflow-hidden rounded-xl border border-border bg-bg-panel"
      data-testid="quiz-v2-flaw-lines"
    >
      {lines.map((text, index) => {
        const state = optionState(index, picked === null ? [] : [picked], locked, answerKey === null ? null : [answerKey]);
        const verdict =
          state === "correct" ? "correct" : state === "chosen-wrong" ? "wrong" : null;
        const chosen = picked === index;
        return (
          <button
            key={index}
            type="button"
            role="radio"
            aria-checked={chosen}
            aria-disabled={locked || undefined}
            aria-label={`Line ${index + 1}. ${text}${
              state === "correct"
                ? " — the wrong line"
                : state === "chosen-wrong"
                  ? " — your pick, not the wrong line"
                  : ""
            }`}
            tabIndex={index === focus ? 0 : -1}
            onClick={() => {
              setFocus(index);
              if (!locked) onPick(index);
            }}
            data-state={state}
            className={cn(
              "flex min-h-12 w-full items-center gap-4 px-4 py-2.5 text-left text-lg text-text",
              index > 0 && "border-t border-border",
              LINE_LOOK[state],
              !locked && !chosen && "hover:bg-bg-subtle",
            )}
            data-testid={`quiz-v2-flaw-lines-option-${index}`}
          >
            <span aria-hidden="true" className="w-3 shrink-0 text-xs font-semibold text-text-muted">
              {index + 1}
            </span>
            <span className="min-w-0 flex-1 leading-snug">{text}</span>
            <span className="grid size-6 shrink-0 place-items-center">
              {verdict && <VerdictBadge verdict={verdict} size={24} />}
            </span>
          </button>
        );
      })}
    </div>
  );
}

export function FlawQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const lines = asArray(payload.lines).map((l) => String(l ?? ""));
  const picked = draft?.line;
  const keyLine = result?.key?.wrong_line;

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-flaw">
      <FlawLines
        lines={lines}
        picked={isIndex(picked) ? (picked as number) : null}
        onPick={(index) => onDraft({ ...asRecord(draft), line: index })}
        locked={Boolean(locked)}
        answerKey={isIndex(keyLine) ? (keyLine as number) : null}
      />
      {/* The fix is asked for ONLY after a line is picked. §4.14 scores a
          wrong line at 0 whatever the fix says, so asking for the fix first
          invites a student to write a paragraph that cannot earn anything. */}
      {isIndex(picked) && (
        <WrittenBox
          value={typeof draft?.fix === "string" ? draft.fix : ""}
          onChange={(fix) => onDraft({ ...asRecord(draft), fix })}
          locked={locked}
          label="Your fix"
          testid="quiz-v2-flaw-fix"
          rows={2}
          counter={false}
          placeholder="How would you fix it?"
          mark={markOf(result)}
        />
      )}
    </div>
  );
}

export function flawAnswered(draft: Draft): boolean {
  // Both halves. §4.14 gives half marks for the right line with a rejected
  // fix, so there is always something to gain by writing one — but a line
  // with no fix at all cannot earn the other half.
  return isIndex(draft?.line) && hasText(draft?.fix);
}
