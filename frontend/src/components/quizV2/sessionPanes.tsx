"use client";

/**
 * The screens a session has before there is a question on it (handoff
 * §10.3), and the two small facts they are chosen by.
 *
 * A session exists before its questions do, so there are moments with no
 * question to draw: its page being read, and "Building your quiz" until
 * the first one is written and the session has been started. They live
 * here rather than in `QuizV2Screen` because that file is the surface's one
 * stateful component and is as long as a file is allowed to be; nothing
 * below holds state or makes a request.
 */

import React from "react";

import type { QuizV2State } from "@/lib/quizV2/machine";
import type { QuizV2SessionConcept } from "@/lib/quizV2/types";

import { QuizV2Loading, STEPS } from "./QuizV2Loading";
import type { QuizV2Screen } from "./QuizV2Root";

/**
 * What to call this quiz.
 *
 * The concepts name it, because that is what the student chose and what the
 * questions are about. Two are listed; past that the count says the rest,
 * since a header that wraps to three lines has stopped being a header.
 */
export function quizTitle(concepts: readonly QuizV2SessionConcept[]): string {
  const named = concepts.map((c) => c.name).filter((n) => n.trim());
  if (named.length === 0) return "Your quiz";
  if (named.length <= 2) return named.join(" · ");
  return `${named[0]} · ${named[1]} +${named.length - 2} more`;
}

/** A session's own page (or the hub's "Start quiz", which skips Setup) has
 *  nothing to show until the session has been read. */
export function isOpening(entry: { sessionId: string | null; start: boolean }, starting: boolean) {
  return Boolean(entry.sessionId) || (entry.start && starting);
}

/** The step a finished generation is on: the last of the four. */
const LAST_STEP = STEPS[STEPS.length - 1].key;

/**
 * The two screens with no question on them: a session being read, and
 * "Building your quiz" (handoff §10.3).
 *
 * Building is drawn full-height, with its own header, as the prototype's
 * frame is: it is not inside the session's chrome, because there is no
 * question for that chrome to belong to yet.
 */
export function BuildingPane({
  screen,
  state,
  onLeave,
}: {
  screen: QuizV2Screen;
  state: QuizV2State;
  onLeave: () => void;
}) {
  if (screen === "opening") {
    return (
      <p role="status" className="px-page-x py-page-y text-md text-text-muted" data-testid="quiz-v2-opening">
        Opening your quiz…
      </p>
    );
  }
  if (screen !== "loading") return null;
  return (
    <div className="flex h-dvh min-h-0 flex-col">
      <QuizV2Loading
        // Once the writing is over the screen says so, whatever this page
        // heard of it: a quiz built earlier and opened now (the Study hub's
        // Resume card) was never followed here, and "Reading slides and
        // notes" would be untrue of it. So would it between the main round
        // and the retry questions.
        step={state.generation === "done" ? LAST_STEP : state.step}
        detail={state.stepDetail}
        title={quizTitle(state.concepts)}
        tips={state.tips.map((text) => ({ tag: "Tip", text }))}
        // The student is either waiting for the first question or has
        // caught up with the writer partway through.
        waiting={state.begun ? "next" : "first"}
        onLeave={onLeave}
      />
    </div>
  );
}

/**
 * Where a session lives (§3.6), keeping what says where the student came
 * from so Back and Leave still go there.
 */
export function sessionHref(sessionId: string, params: URLSearchParams | null): string {
  const kept = new URLSearchParams();
  for (const key of ["from", "return", "course"]) {
    const value = params?.get(key);
    if (value) kept.set(key, value);
  }
  const query = kept.toString();
  return `/quiz/session/${encodeURIComponent(sessionId)}${query ? `?${query}` : ""}`;
}
