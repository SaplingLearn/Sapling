"use client";

/**
 * What a finished session shows (handoff §6.8).
 *
 * Every quiz ends on the summary, a quick review included (owner decision,
 * 2026-12-08): it is an ordinary session on the due concepts, so it has the
 * ordinary ending. `QuizV2Screen` only says where the buttons go.
 */

import React from "react";

import type { HandoffCta } from "@/lib/learningHandoffs";
import type { QuizV2State } from "@/lib/quizV2/machine";
import type { QuizV2Summary as QuizV2SummaryPayload, QuizV2TypeInfo } from "@/lib/quizV2/types";

import { QuizV2Summary } from "./QuizV2Summary";

export function FinishPane({
  state,
  types,
  handoffs,
  score,
  onHub,
  onRunAgain,
}: {
  state: QuizV2State;
  types?: QuizV2TypeInfo[];
  handoffs: HandoffCta[];
  score: QuizV2SummaryPayload["score"] | null;
  onHub: () => void;
  onRunAgain: () => void;
}) {
  const typeNames = React.useMemo(
    () => Object.fromEntries((types ?? []).map((t) => [t.key, t.name])),
    [types],
  );
  const session = state.session;
  // Nothing is drawn until the completion call is back: the summary lands
  // once, with its answers, and its count-ups start from the real numbers.
  if (!session || !state.finished) {
    return <p role="status" data-testid="quiz-v2-finishing" className="sr-only">Finishing your quiz…</p>;
  }
  return (
    <QuizV2Summary
      session={session}
      items={state.items}
      mastery={state.mastery}
      score={score}
      typeNames={typeNames}
      xpEnabled={state.xp?.enabled === true}
      handoffs={handoffs}
      onHub={onHub}
      onRunAgain={onRunAgain}
    />
  );
}
