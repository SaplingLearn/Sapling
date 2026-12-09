// @vitest-environment jsdom
/**
 * Leaving, resuming and failing (Phase 3 step 15; spec §9.6, §11).
 *
 * These are the screens a student meets when something goes wrong, which is
 * where a product keeps them or loses them. Two rules do most of the work:
 *
 * - every error names what to do NEXT, because a code and an apology leave
 *   a student with nowhere to click;
 * - a "Try again" is only offered where trying again can actually work —
 *   `NOT_ENOUGH_ITEMS` is explicitly not retryable with the same plan, so
 *   offering it would spend their time on a failure we can predict.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import {
  ERRORS,
  QuizV2Error,
  QuizV2LeaveDialog,
  QuizV2StaleDialog,
  QuizV2Offline,
  QuizV2ResumeCard,
  errorFor,
} from "./QuizV2States";
import { screenOf } from "./QuizV2Root";

afterEach(() => cleanup());

// ── errors name the next step ───────────────────────────────────────────────

it("has copy for every generation failure the backend can send", () => {
  // The backend's enum is the contract; a code with no copy falls back to
  // something generic, which is a worse screen than the one we could have
  // written.
  for (const code of [
    "QUIZ_V2_GENERATION_FAILED",
    "QUIZ_V2_NOT_ENOUGH_ITEMS",
    "QUIZ_V2_RATE_LIMITED",
    "QUIZ_V2_SESSION_CLOSED",
    "QUIZ_V2_SESSION_NOT_FOUND",
  ]) {
    expect(ERRORS[code]).toBeDefined();
    expect(ERRORS[code].body.length).toBeGreaterThan(20);
  }
});

it("falls back rather than showing a raw code", () => {
  const fallback = errorFor("QUIZ_V2_SOMETHING_NEW");
  expect(fallback.title).not.toContain("QUIZ_V2");
  expect(errorFor(null).title).toBe(fallback.title);
});

it("says a failed generation cost them nothing", () => {
  // The fact that decides whether they try again: a student who thinks a
  // failure used up a daily slot will not risk a second one.
  render(<QuizV2Error code="QUIZ_V2_GENERATION_FAILED" onRetry={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-error-body")).toHaveTextContent("Nothing was used up");
  expect(screen.getByTestId("quiz-v2-error-retry")).toBeInTheDocument();
});

it("does not offer Try again where trying again cannot work", () => {
  // §6.5: not retryable with the same plan. It sends them to widen the mix.
  render(<QuizV2Error code="QUIZ_V2_NOT_ENOUGH_ITEMS" onRetry={vi.fn()} onSetup={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-error-retry")).toBeNull();
  expect(screen.getByTestId("quiz-v2-error-setup")).toBeInTheDocument();
});

it("tells a rate-limited student what they can still do", () => {
  // "Come back tomorrow" with nothing else is a dead end on a screen they
  // reached by trying to study.
  render(<QuizV2Error code="QUIZ_V2_RATE_LIMITED" />);
  expect(screen.getByTestId("quiz-v2-error-body")).toHaveTextContent("still answer and retry");
});

it("lets the server overrule the retry offer", () => {
  // The server refunds the rate-limit slot and knows whether a retry is
  // worth anything; this screen only decides what to say.
  render(<QuizV2Error code="QUIZ_V2_GENERATION_FAILED" retryable={false} onRetry={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-error-retry")).toBeNull();
});

it("is announced", () => {
  render(<QuizV2Error code="QUIZ_V2_GENERATION_FAILED" />);
  expect(screen.getByTestId("quiz-v2-error")).toHaveAttribute("role", "alert");
});

it("retries and reconfigures", () => {
  const onRetry = vi.fn();
  const onSetup = vi.fn();
  render(<QuizV2Error code="QUIZ_V2_GENERATION_FAILED" onRetry={onRetry} onSetup={onSetup} />);
  fireEvent.click(screen.getByTestId("quiz-v2-error-retry"));
  fireEvent.click(screen.getByTestId("quiz-v2-error-setup"));
  expect(onRetry).toHaveBeenCalled();
  expect(onSetup).toHaveBeenCalled();
});

// ── leaving (§9.6) ──────────────────────────────────────────────────────────

it("says the simulation's sentence: how far they are, and that it is saved", () => {
  // The fear that stops a student leaving is losing the eight questions
  // they have already done. `leaveText`, Quiz Simulation.dc.html:1529.
  render(<QuizV2LeaveDialog answered={8} total={12} onLeave={vi.fn()} onStay={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-leave-dialog")).toHaveTextContent(
    "You've answered 8 of 12. Your progress is saved and you can pick up where you left off.",
  );
});

it("says the quiz is open in another tab, and offers only a reload", () => {
  // Behind it is a question the server will refuse (§3.6), so there is no
  // way to close it and go on answering.
  const onReload = vi.fn();
  render(<QuizV2StaleDialog onReload={onReload} />);
  const dialog = screen.getByTestId("quiz-v2-stale-dialog");
  expect(dialog).toHaveTextContent("This quiz is open in another tab");
  expect(dialog.querySelectorAll("button")).toHaveLength(1);
  fireEvent.click(screen.getByTestId("quiz-v2-stale-reload"));
  expect(onReload).toHaveBeenCalledTimes(1);
});

it("counts from nought, as the simulation does on the first question", () => {
  render(<QuizV2LeaveDialog total={12} onLeave={vi.fn()} onStay={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-leave-dialog")).toHaveTextContent("You've answered 0 of 12.");
});

it("still says it is saved when it cannot count", () => {
  render(<QuizV2LeaveDialog onLeave={vi.fn()} onStay={vi.fn()} />);
  const dialog = screen.getByTestId("quiz-v2-leave-dialog");
  expect(dialog).toHaveTextContent("Your progress is saved");
  expect(dialog).not.toHaveTextContent("answered");
});

it("focuses the safe choice", async () => {
  // A dialog that opens with the destructive button focused turns a stray
  // Enter into a lost session.
  render(<QuizV2LeaveDialog onLeave={vi.fn()} onStay={vi.fn()} />);
  await waitFor(() =>
    expect(document.activeElement).toBe(screen.getByTestId("quiz-v2-leave-stay")),
  );
});

it("is a modal dialog with a name", () => {
  render(<QuizV2LeaveDialog onLeave={vi.fn()} onStay={vi.fn()} />);
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAttribute("aria-modal", "true");
  expect(dialog).toHaveAccessibleName("Leave session?");
});

it("closes on Escape without leaving", () => {
  const onLeave = vi.fn();
  const onStay = vi.fn();
  render(<QuizV2LeaveDialog onLeave={onLeave} onStay={onStay} />);
  fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
  expect(onStay).toHaveBeenCalled();
  expect(onLeave).not.toHaveBeenCalled();
});

it("leaves when asked", () => {
  const onLeave = vi.fn();
  render(<QuizV2LeaveDialog onLeave={onLeave} onStay={vi.fn()} />);
  fireEvent.click(screen.getByTestId("quiz-v2-leave-confirm"));
  expect(onLeave).toHaveBeenCalled();
});

// ── resuming (§9.6) ─────────────────────────────────────────────────────────

it("says which question they are on, not how many are behind them", () => {
  // A student reading "8 of 12 answered" has to do the sum before they know
  // what they are walking back into.
  render(
    <QuizV2ResumeCard title="Cell Division" done={8} total={12} onResume={vi.fn()} />,
  );
  expect(screen.getByTestId("quiz-v2-resume-progress")).toHaveTextContent("Question 9 of 12");
});

it("does not run past the end on a session with every item answered", () => {
  render(<QuizV2ResumeCard title="x" done={12} total={12} onResume={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-resume-progress")).toHaveTextContent("Question 12 of 12");
});

it("says when they stopped, when the caller knows", () => {
  // A quiz paused three days ago is a different decision from one paused at
  // lunch, and the card is where that decision is made.
  render(
    <QuizV2ResumeCard
      title="Cell Division"
      done={4}
      total={12}
      pausedLabel="Paused 2 hours ago"
      onResume={vi.fn()}
    />,
  );
  expect(screen.getByTestId("quiz-v2-resume-progress")).toHaveTextContent("Paused 2 hours ago");
});

it("shows the progress as a bar a screen reader can read", () => {
  render(<QuizV2ResumeCard title="x" done={4} total={12} onResume={vi.fn()} />);
  const bar = screen.getByRole("progressbar");
  expect(bar).toHaveAccessibleName("4 of 12 answered");
  expect(bar).toHaveAttribute("aria-valuenow", "4");
});

it("resumes and discards", () => {
  const onResume = vi.fn();
  const onDiscard = vi.fn();
  render(
    <QuizV2ResumeCard
      title="Cell Division"
      done={8}
      total={12}
      onResume={onResume}
      onDiscard={onDiscard}
    />,
  );
  fireEvent.click(screen.getByTestId("quiz-v2-resume"));
  fireEvent.click(screen.getByTestId("quiz-v2-resume-discard"));
  expect(onResume).toHaveBeenCalled();
  expect(onDiscard).toHaveBeenCalled();
});

it("offers no discard when there is nowhere to send it", () => {
  render(<QuizV2ResumeCard title="x" done={1} total={2} onResume={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-resume-discard")).toBeNull();
});

// ── offline (§11) ───────────────────────────────────────────────────────────

it("reassures rather than alarms when the connection drops", () => {
  // Deliberately a status, not an alert: a dropped connection mid-quiz is
  // recoverable, and interrupting a student to say so is worse than letting
  // them read it when they look up.
  render(<QuizV2Offline />);
  const offline = screen.getByTestId("quiz-v2-offline");
  expect(offline).toHaveAttribute("role", "status");
  expect(offline).toHaveTextContent("answers are saved");
});

it("lets them try the connection again", () => {
  const onRetry = vi.fn();
  render(<QuizV2Offline onRetry={onRetry} />);
  fireEvent.click(screen.getByTestId("quiz-v2-offline-retry"));
  expect(onRetry).toHaveBeenCalled();
});

// ── which screen the state means (step 17) ──────────────────────────────────

it("sends a student with no session to Setup, not a spinner", () => {
  expect(screenOf({ error: null, phase: "loading", sessionId: null }, false)).toBe("setup");
});

it("draws nothing of Setup on a session's own page before it has been read", () => {
  // The student did not come to this URL to choose anything.
  expect(screenOf({ error: null, phase: "loading", sessionId: null }, true)).toBe("opening");
});

it("shows Building when the next question is still being written", () => {
  // Handoff §10.3: after Start, or when the student has caught up with the
  // writer. Not before — a session that has only been opened stops at
  // Session start, which is drawn from its plan.
  expect(screenOf({ error: null, phase: "building", sessionId: "qs_1" }, false)).toBe("loading");
});

it("shows the error screen above everything else", () => {
  // A failure mid-session must not be hidden behind the question.
  expect(screenOf({ error: { code: "x" }, phase: "answering", sessionId: "qs_1" }, false)).toBe(
    "error",
  );
});

it("shows the summary when the session is done", () => {
  expect(screenOf({ error: null, phase: "summary", sessionId: "qs_1" }, false)).toBe("summary");
});

it("treats every answering phase as the session", () => {
  for (const phase of ["answering", "feedback"]) {
    expect(screenOf({ error: null, phase, sessionId: "qs_1" }, false)).toBe("session");
  }
});

it("stops between the rounds rather than running them together", () => {
  // §9.3: the main round's end is not the quiz's end. The intro says what
  // the retry round IS — isomorphs, not the questions they just missed —
  // before the first one is on screen.
  expect(screenOf({ error: null, phase: "retry-intro", sessionId: "qs_1" }, false)).toBe(
    "retry-intro",
  );
});

it("holds a built quiz on the preview rather than starting it", () => {
  // §9.1: the confirm screen. Falling through to the session here would
  // start the clock on a quiz the student has not agreed to yet.
  expect(screenOf({ error: null, phase: "preview", sessionId: "qs_1" }, false)).toBe("preview");
});
