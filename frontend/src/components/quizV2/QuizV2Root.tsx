"use client";

/**
 * The quiz surface at `/quiz` (Phase 3 step 17).
 *
 * This is the shell: which screen is showing, and what the session needs
 * from the URL. The screens themselves are the components beside it.
 */

import React from "react";

import { QuizV2Error } from "./QuizV2States";

export type QuizV2Screen =
  | "setup"
  /** A session's page before the session has been read: nothing to draw
   *  yet, and not Setup — the student did not come here to choose. */
  | "opening"
  | "loading"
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
  opening: boolean,
): QuizV2Screen {
  if (state.error) return "error";
  if (state.phase === "summary") return "summary";
  // "Building your quiz": the next question is still being written
  // (handoff §10.3), or the quiz is built and about to open on question 1.
  // The same screen holds the moment between the main round and the retry
  // questions (§9.3), which the server is choosing.
  if (state.phase === "building" || state.phase === "retry-wait") return "loading";
  if (state.phase !== "loading") return "session";
  // `loading` is the state before anything has been read. On a session's
  // own page that is a session on its way; anywhere else nothing has been
  // asked for, and that is Setup. Opening a quiz from Setup stays on Setup
  // with its button busy: the request takes a moment, and a different
  // screen for that moment would be a flash.
  return opening ? "opening" : "setup";
}

/**
 * Which screens own the whole viewport (handoff §3.2).
 *
 * Building, every question, feedback, the drawer, shortcuts, the leave
 * dialog, retry and the summary are **focus mode**: no SideNav, no
 * TopNav, no app top bar, and the only way out is the session's own close or
 * the summary's buttons. Setup and the Builder stay in the app shell, because
 * a student choosing what to practise has not committed to anything yet.
 */
export function isFocusScreen(screen: QuizV2Screen): boolean {
  return screen !== "setup";
}

export interface QuizV2RootProps {
  /** The session's status, or null before one exists. */
  status?: string | null;
  /**
   * The screen the SCREEN decided, when it has one.
   *
   * `screenFor(status)` only knows the session's status, and the machine
   * knows more: a quiz waiting on its next question is `in_progress` and
   * on Building, not on a question. The caller knows; it says.
   */
  screen?: QuizV2Screen;
  from?: string | null;
  children?: React.ReactNode;
  errorCode?: string | null;
  onRetry?: () => void;
  onSetup?: () => void;
}

export function QuizV2Root({
  status,
  screen: given,
  errorCode,
  onRetry,
  onSetup,
  children,
}: QuizV2RootProps) {
  const screen = errorCode ? "error" : (given ?? screenFor(status));
  const focus = isFocusScreen(screen);

  return (
    <main
      // Focus mode is full-bleed: `SessionLayout` owns the fixed 76px header,
      // the 100px footer and the scrolling middle, so a width or a padding
      // here would fight it. In the app shell the column is 1000px, which is
      // what the reference's screens are drawn at.
      className={
        focus
          ? "flex w-full flex-col"
          : // The app's page gutter (32 a side, 24 above and below).
            "mx-auto flex w-full max-w-250 flex-col gap-6 px-8 py-6"
      }
      // The hook `globals.css` matches from `html` to hide the SideNav and
      // TopNav for the length of the attempt. `data-bands` names the
      // surface whose space this is (tokens.css, "Screen-size bands"): the
      // session is drawn on a 40px inset, an app page on 32.
      {...(focus ? { "data-quiz-session": "", "data-bands": "session" } : {})}
      data-testid="quiz-v2-root"
      data-screen={screen}
    >
      {screen === "error" ? (
        // Focus mode has no page padding of its own (`SessionLayout` draws
        // its bands edge to edge), so the error stands on the page inset.
        <div className="px-page-x py-page-y">
          <QuizV2Error code={errorCode ?? null} onRetry={onRetry} onSetup={onSetup} />
        </div>
      ) : (
        children
      )}
    </main>
  );
}
