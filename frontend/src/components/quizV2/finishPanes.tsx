"use client";

/**
 * What a finished session shows (handoff §6.8).
 *
 * Every quiz ends on the summary, a quick review included (owner decision,
 * 2026-12-08): it is an ordinary session on the due concepts, so it has the
 * ordinary ending. It stands in the session frame's column; the way out is
 * the frame's own, in the top bar, like on every other state.
 */

import React from "react";

import { Skeleton } from "@/components/Skeleton";
import type { HandoffCta } from "@/lib/learningHandoffs";
import type { QuizV2State } from "@/lib/quizV2/machine";

import { QuizV2Summary } from "./QuizV2Summary";

/**
 * The summary on its way: its shape (the result, the two counts, the
 * mastery rows) while the completion call is out. The summary lands once,
 * with its answers, so nothing is drawn from numbers that are about to
 * change.
 */
function FinishingSkeleton() {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Finishing your quiz"
      className="flex flex-col gap-6"
      data-testid="quiz-v2-finishing"
    >
      <div className="flex flex-col gap-3">
        <Skeleton width={200} height={24} />
        <Skeleton width="45%" height={14} />
        <Skeleton height={20} />
      </div>
      <div className="card grid grid-cols-2 gap-4 p-4">
        <Skeleton height={40} />
        <Skeleton height={40} />
      </div>
      <div className="flex flex-col gap-3">
        {Array.from({ length: 3 }, (_, i) => (
          <Skeleton key={i} height={28} />
        ))}
      </div>
    </div>
  );
}

export function FinishPane({
  state,
  handoffs,
  onRunAgain,
}: {
  state: QuizV2State;
  handoffs: HandoffCta[];
  onRunAgain: () => void;
}) {
  if (!state.session || !state.finished) return <FinishingSkeleton />;
  return (
    <QuizV2Summary
      items={state.items}
      mastery={state.mastery}
      handoffs={handoffs}
      onRunAgain={onRunAgain}
    />
  );
}
