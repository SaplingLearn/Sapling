"use client";

/**
 * What a finished session shows (handoff §6.8, §8.4).
 *
 * A quiz ends on the summary; a quick review ends on its own, shorter
 * screen. Which one is a fact about the session, so it is decided here
 * and not in `QuizV2Screen`, which only says where its buttons go.
 */

import React from "react";

import type { HandoffCta } from "@/lib/learningHandoffs";
import type { QuizV2State } from "@/lib/quizV2/machine";
import type { QuizV2Summary as QuizV2SummaryPayload, QuizV2TypeInfo } from "@/lib/quizV2/types";

import { QuizV2ReviewDone } from "./QuizV2ReviewDone";
import type { QuizV2ReviewDoneResult } from "./QuizV2ReviewDone";
import { QuizV2Summary } from "./QuizV2Summary";
import { markOf } from "./summary";

/** The Study hub, told which session to play its progress update for
 *  (handoff §8.6). */
export function hubAfter(sessionId: string | null): string {
  return sessionId ? `/study?after=${encodeURIComponent(sessionId)}` : "/study";
}

/** One line per review question the student answered. Partly right is not
 *  "Correct": the done screen has two words, and the kinder one would be
 *  the untrue one. */
export function reviewResults(state: Pick<QuizV2State, "items" | "concepts">): QuizV2ReviewDoneResult[] {
  const names = new Map(state.concepts.map((c) => [c.concept_id, c.name]));
  return state.items
    .filter((item) => markOf(item) !== "unanswered")
    .map((item) => ({
      concept: names.get(item.concept_node_id ?? "") ?? "",
      prompt: String(item.payload.prompt ?? "") || undefined,
      rating: markOf(item) === "correct" ? "correct" : "missed",
    }));
}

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
  const xpEnabled = state.xp?.enabled === true;
  if (session.entry === "quick_review") {
    return (
      <QuizV2ReviewDone
        results={reviewResults(state)}
        xp={xpEnabled ? session.xp_delta : undefined}
        onBackToHub={onHub}
      />
    );
  }
  return (
    <QuizV2Summary
      session={session}
      items={state.items}
      mastery={state.mastery}
      score={score}
      typeNames={typeNames}
      xpEnabled={xpEnabled}
      handoffs={handoffs}
      onHub={onHub}
      onRunAgain={onRunAgain}
    />
  );
}
