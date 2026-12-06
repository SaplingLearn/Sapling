"use client";
// A graded check (design: Chat.dc.html "Graded review question", "Written
// check with hints", "Worked example opened", and once answered "Answer marked
// correct", "Half credit", "Not quite"). Live, the card asks: options (a
// multiple-choice item), the hints taken so far, then How sure? · Hint ·
// I don't know · Submit. A written answer is typed in the composer
// (`answerInComposer`). Answered, the same card stays in the conversation as
// the record: the options locked with the pick marked, the hints, and the
// verdict row at its foot.
import { HINT_LADDER_COPY, HintSteps, clock, creditLabel, laddersEnd, nextHintLabel, nextIsWorkedSteps, useCountdown, type HintLadderView } from "./question/HintLadder";
import React, { useLayoutEffect, useRef } from "react";
import { type LoopCheckItem } from "@/lib/api";
import { ConfidenceControl } from "./ConfidenceControl";
import { Button } from "@/components/ui";
import { OptionList, type OptionOutcome } from "./OptionList";
import { modalOpen } from "./modalOpen";
import { type Draft, type HintView, OPEN_QUESTION_ID, focusAnswerStart } from "./loopShared";
import { AnswerField, CHECKING, DONT_KNOW, QuestionActions, QuestionCard, QuestionNote, SUBMIT_ANSWER } from "./question/QuestionCard";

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

/** The written answer's note: it goes in the composer and is graded on send. */
export const COMPOSER_ANSWER_NOTE = "Type your answer in the chat below. It's graded when you send it.";

/** The card's one muted line, by priority: a refused hint, the wait, where a
 *  written answer goes, the worked steps' warning. */
function noteFor(hint: HintView, locked: boolean, inComposer: boolean, steps: HintLadderView["steps"]): string | null {
  if (hint && "denied" in hint) return HINT_DENIED_COPY[hint.denied] ?? HINT_DENIED_FALLBACK;
  if (locked) return HINT_LADDER_COPY.locked;
  if (inComposer) return COMPOSER_ANSWER_NOTE;
  if (nextIsWorkedSteps(steps) && !laddersEnd(steps)) return HINT_LADDER_COPY.stepsWarning;
  return null;
}

export type CheckAnswered = {
  /** How the pick reads: ✓ right, ✕ wrong, or (I don't know) just locked. */
  outcome: OptionOutcome;
  /** The verdict row (`VerdictSlot`) at the card's foot. */
  verdict?: React.ReactNode;
  /** The graded result's key letter (`LoopTurnResult.correct_option`): after a
   *  miss the right row is marked ✓ "Correct" too. Never set before the grade. */
  correctOption?: string | null;
};

export function CheckCard({
  item, conceptName, draft, setDraft, busy, hint, hintBusy, hintRetry, onSubmit, onIdk, onHint, selfExplain,
  ladder, answerInComposer = false, answered = null,
}: {
  item: LoopCheckItem;
  /** The concept the check is on (the line beside the Graded chip). */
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
  /** spec §13 A139: an open "why" prompt, rendered under the hint it follows. */
  selfExplain?: React.ReactNode;
  /** The hints taken on this question and the wait a locked hint owes
   *  (question/HintLadder.tsx). */
  ladder: HintLadderView;
  /** A written answer is typed in the composer: no box and no Submit here. */
  answerInComposer?: boolean;
  /** The answer was sent: the card is the record (no foot row). */
  answered?: CheckAnswered | null;
}) {
  const mc = item.format === "mc_reason";
  const live = answered === null;
  // K09: a loading hint (its rung already charged) is shown first
  const canSubmit = !busy && !hintBusy && (mc ? draft.option !== "" : draft.answer.trim() !== "");
  const cardRef = useRef<HTMLElement>(null);
  // spec §13 A135: a posed check takes focus — its options' tab stop (or its
  // answer box), named by the question — so a screen reader is told a question
  // appeared and the student can answer at once.
  useLayoutEffect(() => {
    if (!live || modalOpen()) return;
    focusAnswerStart(cardRef.current);
  }, [item.question_hash, live]);
  // While a hint loads the Hint button keeps focus (aria-disabled, not
  // disabled: a disabled control drops focus to the page).
  const waitLeft = useCountdown(ladder.waitUntil);
  const locked = waitLeft > 0;
  const hintUnavailable = hintBusy || busy || locked || laddersEnd(ladder.steps);
  const inComposer = answerInComposer && !mc;
  const credit = live || ladder.steps.length > 0 ? creditLabel(ladder.steps) : null;
  const note = live ? noteFor(hint, locked, inComposer, ladder.steps) : null;
  return (
    // Keyed on the question: the next check rises in as a new card.
    <QuestionCard
      key={item.question_hash}
      graded
      meta={conceptName || "Question"}
      credit={credit}
      prompt={item.prompt}
      promptId={inComposer && live ? OPEN_QUESTION_ID : undefined}
      head={{ testId: "loop-check-prompt", "data-question-hash": item.question_hash, "data-format": item.format }}
      testId="loop-check-card"
      data={{ "data-answered": live ? undefined : "true" }}
      sectionRef={cardRef}
    >
      {({ promptId }) => (
        <>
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
          {live && !mc && !inComposer && (
            <AnswerField label="Your answer" name="answer" testId="loop-attempt-input" start
              value={draft.answer} disabled={busy}
              onChange={(answer) => setDraft((d) => ({ ...d, answer }))}
              onSubmit={() => { if (canSubmit) onSubmit(); }} />
          )}
          <HintSteps steps={ladder.steps} />
          {selfExplain}
          {live && (
            <QuestionActions
              leading={
                <ConfidenceControl testIdPrefix="loop-check-confidence" value={draft.confidence}
                  onChange={(confidence) => setDraft((d) => ({ ...d, confidence }))} disabled={busy} />
              }
              submit={inComposer ? undefined : { label: SUBMIT_ANSWER, busyLabel: CHECKING, busy, disabled: !canSubmit, onClick: onSubmit, testId: "loop-attempt-submit" }}
              optOut={{ label: DONT_KNOW, disabled: busy || hintBusy, onClick: onIdk, testId: "loop-attempt-idk" }}
            >
              <Button
                data-testid="loop-hint-button"
                size="sm"
                className="aria-disabled:cursor-not-allowed aria-disabled:opacity-60"
                aria-disabled={hintUnavailable}
                onClick={() => {
                  if (!hintUnavailable) onHint();
                }}
              >
                {hintBusy ? "Hint…" : hintRetry ? "Retry hint" : locked ? `Hint in ${clock(waitLeft)}` : nextHintLabel(ladder.steps)}
              </Button>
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
          {answered?.verdict}
        </>
      )}
    </QuestionCard>
  );
}
