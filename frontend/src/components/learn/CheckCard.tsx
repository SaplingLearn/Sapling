"use client";
// A check, drawn as one more tutor turn (owner, 2026-12-06: "can it just be
// the normal checks that are just like inline stuff ... like another normal
// chat message"). It is still graded: the grade moves the concept's mastery
// and a hint halves the credit; only the look is the chat's. The turn reads:
//
//   ✓ Check · Recursion                          a quiet label, the trail's style
//   Why does the base case stop?                 the question, in the tutor's type
//   (A) …  (B) …                                 a multiple-choice check's options
//   Hint 1. …                                    the hints taken so far
//   How sure? ……… Hint · I don't know · Submit   a multiple-choice check's row
//
// A written answer is typed in the composer, which carries the Hint (and a
// chat's Skip) while the check is open (ChatPanel's `answer`); a plan-less
// session keeps How sure? / Hint / I don't know on the turn (`inlineActions`).
// Answered, the same turn stays in the conversation as the record: the
// options locked with the pick marked, and the hints. The verdict is quiet
// lines under the tutor's feedback (verdict/VerdictCard.tsx). Key it on the
// question, so the next check arrives as a new turn.
import { HINT_LADDER_COPY, HintSteps, clock, creditLabel, laddersEnd, nextHintLabel, nextIsWorkedSteps, useCountdown, type HintLadderView } from "./question/HintLadder";
import React, { useId, useLayoutEffect, useRef } from "react";
import { type LoopCheckItem } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { Tooltip } from "@/components/ui/Tooltip";
import { BUBBLE, TUTOR_ROW, TutorMark } from "@/components/chat/ChatPanel";
import { TRAIL_LINE } from "@/components/chat/ActivityTrail";
import { COMPOSER_TEXT_ACTION } from "@/components/chat/ComposerFrames";
import { ConfidenceControl } from "./ConfidenceControl";
import { OptionList, type OptionOutcome } from "./OptionList";
import { modalOpen } from "./modalOpen";
import { type Draft, type HintView, OPEN_QUESTION_ID, focusAnswerStart } from "./loopShared";
import { CHECKING, DONT_KNOW, QuestionActions, QuestionNote, SUBMIT_ANSWER } from "./question/QuestionCard";

/** Plain-English lines for POST /hint's denial reasons (routes/learn_loop.py::hint). */
const HINT_DENIED_COPY: Record<string, string> = {
  no_genuine_attempt: HINT_LADDER_COPY.locked,
  // #866 K32: the student wrote an answer; only time alone with the question is missing
  too_soon: HINT_LADDER_COPY.locked,
  dwell: "Stay with this step a little longer before the next hint.",
  ceiling: "That's all the help this question allows right now. Give it your best answer.",
  h6_gate: "That's all the help this question allows right now. Give it your best answer.",
  h6_attempt: "The next step opens after another real try.",
  no_active_item: "There's no open question to hint on right now.",
};
const HINT_DENIED_FALLBACK = "No hint right now. Keep working on it.";

/** The label's word: what the turn is (never "Graded": it reads as a chat). */
export const CHECK_LABEL = "Check";

/** The composer's placeholder while a written check is open: it takes the answer. */
export const CHECK_ANSWER_PLACEHOLDER = "Answer the check…";

/** The check's one muted line, by priority: a refused hint, the wait, the
 *  worked steps' warning. (Where a written answer goes is the composer's
 *  placeholder.) */
function noteFor(hint: HintView, locked: boolean, steps: HintLadderView["steps"]): string | null {
  if (hint && "denied" in hint) return HINT_DENIED_COPY[hint.denied] ?? HINT_DENIED_FALLBACK;
  if (locked) return HINT_LADDER_COPY.locked;
  if (nextIsWorkedSteps(steps) && !laddersEnd(steps)) return HINT_LADDER_COPY.stepsWarning;
  return null;
}

export type CheckAnswered = {
  /** How the pick reads: ✓ right, ✕ wrong, or (I don't know) just locked. */
  outcome: OptionOutcome;
  /** The graded result's key letter (`LoopTurnResult.correct_option`): after a
   *  miss the right row is marked ✓ "Correct" too. Never set before the grade. */
  correctOption?: string | null;
};

/** What the next hint costs, as its tooltip and accessible description say it. */
export function hintCost(steps: HintLadderView["steps"]): string {
  return nextIsWorkedSteps(steps) ? "Uses all the credit" : "Uses half the credit";
}

/** The check's Hint: the next step's name ("Hint", "Hint 2", "Show worked
 *  steps"), "Hint…" while one loads, the wait a locked one owes. While a hint
 *  loads it keeps focus (aria-disabled, not disabled: a disabled control
 *  drops focus to the page). `inComposer`: the composer's bare text action,
 *  its cost in a tooltip and its accessible description, never on screen. */
export function CheckHintButton({ ladder, busy, hintBusy, hintRetry, onHint, inComposer = false }: {
  ladder: HintLadderView;
  busy: boolean;
  hintBusy: boolean;
  hintRetry: boolean;
  onHint: () => void;
  inComposer?: boolean;
}) {
  const costId = useId();
  const waitLeft = useCountdown(ladder.waitUntil);
  const locked = waitLeft > 0;
  const unavailable = hintBusy || busy || locked || laddersEnd(ladder.steps);
  const label = hintBusy ? "Hint…" : hintRetry ? "Retry hint" : locked ? `Hint in ${clock(waitLeft)}` : nextHintLabel(ladder.steps);
  const cost = inComposer && !hintBusy && !locked && !laddersEnd(ladder.steps) ? hintCost(ladder.steps) : null;
  const button = (
    <button
      type="button"
      data-testid="loop-hint-button"
      className={inComposer ? COMPOSER_TEXT_ACTION : "btn btn--sm"}
      aria-disabled={unavailable}
      aria-describedby={cost ? costId : undefined}
      onClick={() => {
        if (!unavailable) onHint();
      }}
    >
      {label}
    </button>
  );
  if (!cost) return button;
  return (
    <>
      {/* The tooltip sets its describedby on this wrapper: the button keeps the cost's. */}
      <Tooltip content={cost}><span className="inline-flex">{button}</span></Tooltip>
      <span id={costId} hidden>{cost}</span>
    </>
  );
}

/** "✓ Check · Recursion": what the turn is, in the activity trail's quiet
 *  style, and — once a hint is taken — what a right answer can still earn. */
function CheckLabel({ id, concept, credit }: { id: string; concept: string | null | undefined; credit: string | null }) {
  return (
    <h2 id={id} className={cn(TRAIL_LINE, "m-0 font-normal")}>
      <span aria-hidden className="grid size-3.5 shrink-0 place-items-center"><Icon name="check" size={14} /></span>
      <span className="shrink-0">{CHECK_LABEL}</span>
      {concept && <><span className="sr-only">, </span><span aria-hidden>·</span><span className="min-w-0 truncate">{concept}</span></>}
      {credit && <><span className="sr-only">, </span><span aria-hidden>·</span><span className="shrink-0" data-testid="question-credit">{credit}</span></>}
    </h2>
  );
}

export function CheckCard({
  item, conceptName, draft, setDraft, busy, hint, hintBusy, hintRetry, onSubmit, onIdk, onHint,
  ladder, inlineActions = false, answered = null,
}: {
  item: LoopCheckItem;
  /** The concept the check is on (the label's second part). */
  conceptName?: string | null;
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  busy: boolean;
  hint: HintView;
  hintBusy: boolean;
  hintRetry: boolean;
  onSubmit: () => void;
  onIdk: () => void;
  onHint: () => void;
  /** The hints taken on this question and the wait a locked hint owes
   *  (question/HintLadder.tsx). */
  ladder: HintLadderView;
  /** A written check's How sure? / Hint / I don't know on the turn (a
   *  plan-less session's: its composer carries no Hint). A multiple-choice
   *  check always has its row: it is answered on the turn. */
  inlineActions?: boolean;
  /** The answer was sent: the turn is the record (no foot row). */
  answered?: CheckAnswered | null;
}) {
  const mc = item.format === "mc_reason";
  const live = answered === null;
  const ownIds = useId();
  const headingId = `${ownIds}-label`;
  // a written answer is typed in the composer, which is described by the question
  const promptId = !mc && live ? OPEN_QUESTION_ID : `${ownIds}-prompt`;
  // K09: a loading hint (its rung already charged) is shown first
  const canSubmit = !busy && !hintBusy && draft.option !== "";
  const turnRef = useRef<HTMLElement>(null);
  // spec §13 A135: a posed check takes focus — its options' tab stop — so a
  // screen reader is told a question appeared and the student can answer at
  // once. (A written one's focus is the composer's: tutor/answered.tsx.)
  useLayoutEffect(() => {
    if (!live || modalOpen()) return;
    focusAnswerStart(turnRef.current);
  }, [item.question_hash, live]);
  const locked = useCountdown(ladder.waitUntil) > 0;
  const actions = live && (mc || inlineActions);
  const credit = ladder.steps.length > 0 ? creditLabel(ladder.steps) : null;
  const note = live ? noteFor(hint, locked, ladder.steps) : null;
  return (
    <section
      ref={turnRef}
      aria-labelledby={headingId}
      data-testid="loop-check-card"
      data-graded="true"
      data-answered={live ? undefined : "true"}
      className={cn(TUTOR_ROW, "w-full")}
    >
      <TutorMark />
      <CheckLabel id={headingId} concept={conceptName} credit={credit} />
      <div data-testid="loop-check-prompt" data-question-hash={item.question_hash} data-format={item.format}>
        <p id={promptId} className={cn(BUBBLE, "m-0 whitespace-pre-wrap")}>{item.prompt}</p>
      </div>
      {mc && (
        <OptionList
          options={item.options ?? []}
          selected={draft.option}
          onSelect={(letter) => setDraft((d) => ({ ...d, option: letter }))}
          testIdPrefix="loop-attempt-option"
          labelledBy={promptId}
          disabled={busy}
          answered={!live}
          outcome={answered?.outcome ?? null}
          correct={answered?.correctOption ?? null}
        />
      )}
      <HintSteps steps={ladder.steps} />
      {actions && (
        <QuestionActions
          leading={
            <ConfidenceControl testIdPrefix="loop-check-confidence" value={draft.confidence}
              onChange={(confidence) => setDraft((d) => ({ ...d, confidence }))} disabled={busy} />
          }
          submit={mc ? { label: SUBMIT_ANSWER, busyLabel: CHECKING, busy, disabled: !canSubmit, onClick: onSubmit, testId: "loop-attempt-submit" } : undefined}
          optOut={{ label: DONT_KNOW, disabled: busy || hintBusy, onClick: onIdk, testId: "loop-attempt-idk" }}
        >
          <CheckHintButton ladder={ladder} busy={busy} hintBusy={hintBusy} hintRetry={hintRetry} onHint={onHint} />
        </QuestionActions>
      )}
      {/* Always in the DOM while live, so a refused hint is announced. */}
      {live && (
        <div aria-live="polite">
          {note && (hint && "denied" in hint
            ? <QuestionNote testId="loop-hint-denied" reason={hint.denied}>{note}</QuestionNote>
            : <QuestionNote testId="loop-check-note">{note}</QuestionNote>)}
        </div>
      )}
    </section>
  );
}
