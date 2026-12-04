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

/** §9.1: where the student came from, so the back link goes back. */
export function backFrom(from: string | null | undefined): { label: string; href: string } | null {
  switch (from) {
    case "hub":
      return { label: "Study Hub", href: "/study" };
    case "guide":
      return { label: "Study Guide", href: "/study-guide" };
    case "tree":
      return { label: "Knowledge Tree", href: "/tree" };
    case "builder":
      return { label: "Quiz Builder", href: "/quiz" };
    default:
      // No `from` means they typed the URL or followed a bare link. A back
      // link to somewhere they have never been is worse than none.
      return null;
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
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 p-6" data-testid="quiz-v2-root" data-screen={screen}>
      {screen === "error" ? (
        <QuizV2Error code={errorCode ?? null} onRetry={onRetry} onSetup={onSetup} />
      ) : (
        children
      )}
    </main>
  );
}
