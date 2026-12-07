"use client";
// The check-in (design: Chat.dc.html "Check-in, in the chat"; wf-session notes
// 1–2). Its questions are tutor turns in the conversation: each one a "Not
// graded" card ("Check-in · 2"), answered with How sure? · I don't know ·
// Submit, and no right or wrong is ever shown. Once answered, a card stays as
// the record: the pick kept, the other options quiet, nothing to press.
import React, { useLayoutEffect, useRef, useState } from "react";
import { type LoopProbeItem } from "@/lib/api";
import { ChatIndent } from "../chat/ChatPanel";
import { Button } from "@/components/ui";
import { ConfidenceControl } from "./ConfidenceControl";
import { OptionList } from "./OptionList";
import { modalOpen } from "./modalOpen";
import { type Draft, OPEN_QUESTION_ID, focusAnswerStart } from "./loopShared";
import { AnswerField, CHECKING, DONT_KNOW, QuestionActions, QuestionCard, QuestionNote, SUBMIT_ANSWER } from "./question/QuestionCard";

/** A written check-in answer goes in the composer. */
export const PROBE_COMPOSER_NOTE = "Type your answer in the chat below. A sentence is plenty.";

/** The card's meta (design "Check-in · 2 of 3"): the backend's upper bound
 *  (`max_questions`) reads "of up to M" while the check-in may stop sooner,
 *  "of M" once this is the last it can ask; no bound, just the number. */
export function probeMeta(number: number, max?: number | null): string {
  if (typeof max !== "number" || !Number.isFinite(max) || max < number) return `Check-in · ${number}`;
  return max === number ? `Check-in · ${number} of ${max}` : `Check-in · ${number} of up to ${max}`;
}

/** One check-in question (live, or the record of an answer already sent). */
export function ProbeCard({
  item, number, draft, setDraft, busy, onSubmit, onIdk, answerInComposer = false, answered = false, animateIn = true, sectionRef,
}: {
  item: LoopProbeItem;
  /** Its place in the check-in: "Check-in · 3". */
  number: number;
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  busy: boolean;
  onSubmit: () => void;
  onIdk: () => void;
  /** A written answer is typed in the composer: no box and no Submit here. */
  answerInComposer?: boolean;
  answered?: boolean;
  animateIn?: boolean;
  sectionRef?: React.Ref<HTMLElement>;
}) {
  const mc = item.format === "mc_reason";
  const inComposer = answerInComposer && !mc;
  const canSubmit = !busy && (mc ? draft.option !== "" : draft.answer.trim() !== "");
  return (
    <QuestionCard
      graded={false}
      animateIn={animateIn}
      sectionRef={sectionRef}
      testId="loop-probe-item"
      data={{ "data-question-hash": item.question_hash, "data-difficulty": item.difficulty, "data-answered": answered ? "true" : undefined }}
      meta={probeMeta(number, item.max_questions)}
      prompt={item.prompt}
      promptId={inComposer && !answered ? OPEN_QUESTION_ID : undefined}
    >
      {({ promptId }) => (
        <>
          {mc && (
            <OptionList
              options={item.options ?? []}
              selected={draft.option}
              onSelect={(letter) => setDraft((d) => ({ ...d, option: letter }))}
              testIdPrefix="loop-probe-option"
              labelledBy={promptId}
              disabled={busy}
              answered={answered}
            />
          )}
          {!answered && !mc && !inComposer && (
            <AnswerField label="Your answer" name="answer" testId="loop-probe-input" start rows={3}
              value={draft.answer} disabled={busy}
              onChange={(answer) => setDraft((d) => ({ ...d, answer }))}
              onSubmit={() => { if (canSubmit) onSubmit(); }} />
          )}
          {!answered && (
            <QuestionActions
              leading={
                <ConfidenceControl testIdPrefix="loop-probe-confidence" value={draft.confidence}
                  onChange={(confidence) => setDraft((d) => ({ ...d, confidence }))} disabled={busy} />
              }
              submit={inComposer ? undefined : { label: SUBMIT_ANSWER, busyLabel: CHECKING, busy, disabled: !canSubmit, onClick: onSubmit, testId: "loop-probe-submit" }}
              optOut={{ label: DONT_KNOW, disabled: busy, onClick: onIdk, testId: "loop-probe-idk" }}
            />
          )}
          {!answered && inComposer && <QuestionNote>{PROBE_COMPOSER_NOTE}</QuestionNote>}
        </>
      )}
    </QuestionCard>
  );
}

/** The live end of the check-in, at the foot of the conversation: the open
 *  question, or the line that says the next one is loading or failed. The
 *  questions already answered stay above it as `ProbeCard answered` records,
 *  each under the tutor turn that posed it. */
export function ProbePanel({
  item, count, draft, setDraft, note, busy, loadFailed, onSubmit, onIdk, onRetry, answerInComposer = false,
}: {
  item: LoopProbeItem | null;
  /** Questions answered so far. */
  count: number;
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  note: string | null;
  busy: boolean;
  /** The next item failed to load (not a pause): offer a retry, never an empty card. */
  loadFailed: boolean;
  onSubmit: () => void;
  onIdk: () => void;
  onRetry: () => void;
  answerInComposer?: boolean;
}) {
  const cardRef = useRef<HTMLElement>(null);
  // spec §13 A135: a new question takes focus — its options' tab stop (or its
  // answer box), named by the question — so a screen reader reads it and the
  // student can answer at once.
  const questionHash = item?.question_hash;
  useLayoutEffect(() => {
    if (!questionHash || modalOpen()) return;
    focusAnswerStart(cardRef.current);
  }, [questionHash]);
  // A new question rises into place; the one on screen when the panel first
  // paints does not move.
  const [firstHash] = useState(questionHash);
  return (
    <ChatIndent>
      <div className="flex flex-col gap-3">
        {!item && busy && <QuestionNote live>Loading the next question…</QuestionNote>}
        {!item && !busy && loadFailed && (
          <div className="flex items-center gap-2.5">
            <QuestionNote live>The next question didn&apos;t load.</QuestionNote>
            <Button data-testid="loop-probe-retry" size="sm" onClick={onRetry}>Try again</Button>
          </div>
        )}
        {item && (
          <ProbeCard key={item.question_hash} item={item} number={count + 1} draft={draft} setDraft={setDraft}
            busy={busy} onSubmit={onSubmit} onIdk={onIdk} answerInComposer={answerInComposer}
            animateIn={questionHash !== firstHash} sectionRef={cardRef} />
        )}
        {note && <QuestionNote live>{note}</QuestionNote>}
      </div>
    </ChatIndent>
  );
}
