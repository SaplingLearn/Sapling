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
  /** A session's page before the session has been read: nothing to draw
   *  yet, and not Setup — the student did not come here to choose. */
  | "opening"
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
  opening: boolean,
): QuizV2Screen {
  if (state.error) return "error";
  if (state.phase === "summary") return "summary";
  // The quiz exists and is waiting to be confirmed (§9.1). Its own screen,
  // not the session's: nothing has been asked yet, so nothing is measured
  // yet, and a student who backs out here has spent no attempt.
  if (state.phase === "preview") return "preview";
  // §9.3's intro: the main round is over but the quiz is not.
  if (state.phase === "retry-intro") return "retry-intro";
  // "Building your quiz": Start has been pressed and the next question is
  // still being written (handoff §10.3).
  if (state.phase === "building") return "loading";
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
 * Session start, Building, every question, feedback, the drawer, shortcuts,
 * the leave dialog, retry and the summary are **focus mode**: no SideNav, no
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
   * `screenFor(status)` cannot tell a preview from a setup — both are a
   * session that has not started — so a root left to derive it on its own
   * put `data-screen="setup"` on the preview and would have handed it the
   * app shell. The caller knows; it says.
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
      // what the reference's screens are drawn at — the session's option list
      // measures exactly 1000 and the preview's type grid is ten 81px columns
      // plus nine 10px gaps, which is 900. At `max-w-3xl` (768px) every one of
      // those wrapped.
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
