"use client";

/**
 * The screens a session has before there is a question on it (handoff
 * §10.3), and the two small facts they are chosen by.
 *
 * A session now exists before its questions do, so there are moments the
 * old flow never had: its page being read, and "Building your quiz" after
 * Start. They live here rather than in `QuizV2Screen` because that file is
 * the surface's one stateful component and is as long as a file is allowed
 * to be; nothing below holds state or makes a request.
 */

import React from "react";

import type { QuizV2State } from "@/lib/quizV2/machine";

import { QuizV2Loading } from "./QuizV2Loading";
import { previewTitle } from "./QuizV2Preview";
import type { QuizV2Screen } from "./QuizV2Root";

/** A session's own page (or the hub's "Start quiz", which skips Setup) has
 *  nothing to show until the session has been read. */
export function isOpening(entry: { sessionId: string | null; start: boolean }, starting: boolean) {
  return Boolean(entry.sessionId) || (entry.start && starting);
}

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
        step={state.step}
        detail={state.stepDetail}
        title={previewTitle(state.concepts)}
        tips={state.tips.map((text) => ({ tag: "Tip", text }))}
        // The student is either waiting for the first question or has
        // caught up with the writer partway through.
        waiting={state.begun ? "next" : "first"}
        onLeave={onLeave}
      />
    </div>
  );
}

/** What Session start counts: the plan, or the questions for a session
 *  whose row carries no plan. */
export function plannedOr(state: QuizV2State): readonly { type: string }[] {
  const slots = state.session?.plan?.slots;
  return slots?.length ? slots : state.items;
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

/** The preset a course with no exam starts on (`Quiz Setup` frame
 *  `s-noexam`). */
export const NO_EXAM_PRESET = "exam_style";

/**
 * Whether the course has an exam to aim a quiz at.
 *
 * Read from the tiles: each carries the exams its concept is on, from the
 * course outline, so "none of them names one" is "there is no exam".
 */
export function hasExam(concepts: readonly { exams?: string[] }[]): boolean {
  return concepts.some((concept) => (concept.exams?.length ?? 0) > 0);
}
