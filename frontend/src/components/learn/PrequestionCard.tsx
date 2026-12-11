"use client";
// Spec §13 A138: the ungraded guess that opens a
// teaching segment. A vetted check item of the concept the plan just moved to,
// asked before any teaching on it (Pan & Carpenter: a prequestion helps when the
// answer follows promptly). "No idea" is always there and costs nothing: the
// guess is never graded, writes no evidence and moves no mastery. The server
// streams the explanation right after it — the answer first, from code — so the
// card only collects the guess. On a resume after the guess was saved but its
// explanation was not served (`answered`), it offers to show the explanation.
//
// Design (wf-verdict note 3): an ungraded card is dashed and says so up front
// ("Not graded · Quick guess"), with its Skip — here "No idea" — at the top.
//
// Accessibility (spec §13 A135): a region named by its heading; a new question
// takes focus (its answer box, described by the question, or the options' tab
// stop, named by it) in a layout effect, unless a modal dialog owns focus; the
// options are a radio group (`OptionList` → `useRadioGroup`).
import React, { useLayoutEffect, useRef, useState } from "react";

import type { LoopPrequestion, LoopPrequestionGuess } from "@/lib/api";
import { Button } from "@/components/ui";
import { OptionList } from "./OptionList";
import { modalOpen } from "./modalOpen";
import { AnswerField, QuestionActions, QuestionCard, QuestionNote } from "./question/QuestionCard";
import { focusInLog } from "../chat/followBottom";

/** The line beside the card's "Not graded" chip. */
export const PREQUESTION_HEADING = "Quick guess";

/** The user row the log shows for a guess — the server saves the same words. */
export function renderGuess(guess: LoopPrequestionGuess): string {
  if (guess.no_idea) return "No idea.";
  if (guess.option !== undefined) {
    const reason = (guess.reason ?? "").trim();
    return `My guess: ${guess.option}${reason ? ` — ${reason}` : ""}`;
  }
  return `My guess: ${(guess.answer ?? "").trim()}`;
}

export function PrequestionCard({
  prequestion,
  busy,
  onGuess,
  onExplain,
}: {
  prequestion: LoopPrequestion;
  busy: boolean;
  /** A guess (a choice or text), or "No idea" (`no_idea: true`). */
  onGuess: (guess: LoopPrequestionGuess) => void;
  /** The `answered` state (a resume): serve the owed explanation. */
  onExplain: () => void;
}) {
  const mc = prequestion.format === "mc_reason" && (prequestion.options?.length ?? 0) > 0;
  const [answer, setAnswer] = useState("");
  const [option, setOption] = useState("");
  const cardRef = useRef<HTMLElement>(null);
  const canSubmit = !busy && (mc ? option !== "" : answer.trim() !== "");

  // A new question takes focus — its first answer control — so a screen reader
  // reads the question and the student can answer at once (spec §13 A135).
  const questionHash = prequestion.question_hash;
  const answered = !!prequestion.answered;
  useLayoutEffect(() => {
    if (modalOpen()) return;
    focusInLog(cardRef.current?.querySelector<HTMLElement>("[data-answer-start]"));
  }, [questionHash, answered]);

  const submit = () => {
    if (!canSubmit) return;
    onGuess(
      mc
        ? { option, no_idea: false }
        : { answer: answer.trim(), no_idea: false },
    );
  };

  // Keyed by the question: a new one rises into place, so the swap reads as a
  // new question rather than the same card's text changing.
  return (
    <QuestionCard
      key={questionHash}
      graded={false}
      dashed
      meta={PREQUESTION_HEADING}
      headAction={answered ? undefined : (
        <Button data-testid="loop-prequestion-no-idea" size="sm" variant="ghost" className="underline"
          disabled={busy} onClick={() => onGuess({ no_idea: true })}>
          No idea
        </Button>
      )}
      prompt={prequestion.prompt}
      promptTestId="loop-prequestion-prompt"
      testId="loop-prequestion"
      sectionRef={cardRef}
      data={{
        "data-question-hash": prequestion.question_hash,
        "data-format": prequestion.format,
        "data-difficulty": prequestion.difficulty,
        "data-answered": answered ? "true" : "false",
      }}
    >
      {({ promptId }) => answered ? (
        <div className="flex flex-wrap items-center gap-2.5">
          <QuestionNote>Your guess is saved.</QuestionNote>
          <Button
            data-testid="loop-prequestion-explain"
            data-answer-start=""
            size="sm"
            variant="primary"
            disabled={busy}
            onClick={onExplain}
          >
            Show the explanation
          </Button>
        </div>
      ) : (
        <>
          {mc ? (
            <OptionList
              options={prequestion.options ?? []}
              selected={option}
              onSelect={setOption}
              testIdPrefix="loop-prequestion-option"
              labelledBy={promptId}
              disabled={busy}
            />
          ) : (
            <AnswerField label="Your guess" name="answer" testId="loop-prequestion-input" start
              value={answer} disabled={busy} onChange={setAnswer} onSubmit={submit} />
          )}
          <QuestionActions
            submit={{ label: "Save guess", busyLabel: "Saving…", busy, disabled: !canSubmit, onClick: submit, testId: "loop-prequestion-submit" }}
          />
        </>
      )}
    </QuestionCard>
  );
}
