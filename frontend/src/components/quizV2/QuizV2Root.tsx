"use client";

/**
 * Which of a session's screens is showing, and the frame the four without a
 * question on them are drawn in (the question screen draws the same frame
 * itself, with its own controls in it: `QuizV2Session`).
 */

import React from "react";

import { QuizFrame, type QuizExit } from "./SessionLayout";
import { QuizV2Error } from "./QuizV2States";

export type QuizV2Screen =
  /** A session's page before the session has been read. */
  | "opening"
  /** "Building your quiz". */
  | "loading"
  | "session"
  | "summary"
  | "error";

/**
 * Which screen a session's status means (§3.1).
 *
 * Derived rather than stored, so the screen and the session row cannot
 * disagree: a student who reloads mid-generation lands where the server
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
    // Nothing read yet: the session is on its way.
    default:
      return "opening";
  }
}

/**
 * Which screen the machine's state means.
 *
 * Pure, so the one piece of routing logic in the surface is testable
 * without a network, a router or a render, and so the screen component
 * stays under the complexity the ratchet allows.
 */
export function screenOf(state: { error: unknown; phase: string }): QuizV2Screen {
  if (state.error) return "error";
  if (state.phase === "summary") return "summary";
  // "Building your quiz": the next question is still being written
  // (handoff §10.3), or the quiz is built and about to open on question 1.
  // The same screen holds the moment between the main round and the retry
  // questions (§9.3), which the server is choosing.
  if (state.phase === "building" || state.phase === "retry-wait") return "loading";
  // `loading` is the state before anything has been read: a session's own
  // page, with the session on its way.
  return state.phase === "loading" ? "opening" : "session";
}

export interface QuizV2RootProps {
  /** The screen the machine reached (`screenOf`). */
  screen: QuizV2Screen;
  /** The quiz's title, for the top bar. */
  title: string;
  /** The way out, last in the top bar. */
  exit: QuizExit | null;
  children?: React.ReactNode;
  errorCode?: string | null;
  onRetry?: () => void;
  onSetup?: () => void;
}

export function QuizV2Root({
  screen: given,
  title,
  exit,
  errorCode,
  onRetry,
  onSetup,
  children,
}: QuizV2RootProps) {
  const screen = errorCode ? "error" : given;
  return (
    <QuizFrame screen={screen} title={title} exit={exit}>
      {screen === "error" ? (
        <QuizV2Error code={errorCode ?? null} onRetry={onRetry} onSetup={onSetup} />
      ) : (
        children
      )}
    </QuizFrame>
  );
}
