"use client";

/**
 * The quiz v2 surface (Phase 3 step 17; spec §14).
 *
 * `/quiz` renders this when the per-user `quiz_v2` flag is on, and the old
 * screen when it is not. That switch is the whole rollout plan: the flag
 * ships off, goes to staff, then 10% → 50% → 100% (§14), and each step is a
 * flag change rather than a deploy.
 *
 * **With the flag off, nothing here runs.** Not a hidden `<div>`, not a
 * prefetch, not a `useEffect` — the component is not rendered at all, so
 * quiz v2 cannot cost a student on the old quiz a single request. That is
 * the promise the whole PR rests on, and the route is where it is kept.
 *
 * This is the shell: which screen is showing, and what the session needs
 * from the URL. The screens themselves are the components beside it.
 */

import React from "react";

import { QuizV2Error } from "./QuizV2States";

export type QuizV2Screen =
  | "setup"
  | "loading"
  | "preview"
  | "retry-intro"
  | "session"
  | "summary"
  | "error";

/**
 * Which screen a session's status means (§3.1).
 *
 * Derived rather than stored, so the screen and the session row cannot
 * disagree — a student who reloads mid-generation lands where the server
 * says they are, not where the client last remembered being.
 */
export function screenFor(status: string | null | undefined): QuizV2Screen {
  switch (status) {
    case "generating":
      return "loading";
    case "ready":
    case "in_progress":
    case "retry":
      return "session";
    case "completed":
      return "summary";
    case "failed":
      return "error";
    // `abandoned` is resumable (§9.6), so it is a session, not an ending.
    case "abandoned":
      return "session";
    default:
      return "setup";
  }
}

/**
 * Which screen the machine's state means.
 *
 * Pure, so the one piece of routing logic in the surface is testable
 * without a network, a router or a render — and so the screen component
 * stays under the complexity the ratchet allows.
 */
export function screenOf(
  state: { error: unknown; phase: string; sessionId: string | null },
  starting: boolean,
): QuizV2Screen {
  if (state.error) return "error";
  if (state.phase === "summary") return "summary";
  // The quiz is built and waiting to be confirmed (§9.1). Its own screen,
  // not the session's: nothing has been asked yet, so nothing is measured
  // yet, and a student who backs out here has spent no attempt.
  if (state.phase === "preview") return "preview";
  // §9.3's intro: the main round is over but the quiz is not.
  if (state.phase === "retry-intro") return "retry-intro";
  if (state.phase !== "loading") return "session";
  // `loading` with no session is the state before anything was asked for:
  // Setup, not a spinner. With one, or while the request is in flight, it
  // is a real generation.
  return state.sessionId === null && !starting ? "setup" : "loading";
}

export interface QuizV2RootProps {
  /** The session's status, or null before one exists. */
  status?: string | null;
  from?: string | null;
  children?: React.ReactNode;
  errorCode?: string | null;
  onRetry?: () => void;
  onSetup?: () => void;
}

export function QuizV2Root({
  status,
  errorCode,
  onRetry,
  onSetup,
  children,
}: QuizV2RootProps) {
  const screen = errorCode ? "error" : screenFor(status);

  return (
    <main
      // 1000px, which is what the reference's screens are drawn at — the
      // session's option list measures exactly 1000 and the preview's type
      // grid is 10 columns of 81px plus 9 gaps of 10, which is 900. At
      // `max-w-3xl` (768px) every one of those wrapped: the questions got
      // taller, the type grid broke to five rows, and screens that fit the
      // design's 900px height needed scrolling.
      className="mx-auto flex w-full max-w-[1000px] flex-col gap-6 p-6"
      data-testid="quiz-v2-root"
      data-screen={screen}
    >
      {screen === "error" ? (
        <QuizV2Error code={errorCode ?? null} onRetry={onRetry} onSetup={onSetup} />
      ) : (
        children
      )}
    </main>
  );
}
