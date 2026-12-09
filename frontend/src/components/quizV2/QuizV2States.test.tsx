// @vitest-environment jsdom
/**
 * Leaving and failing (spec §9.6, §11).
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

it("is the app's load-error pattern: a serif title, a dim sentence, one primary", () => {
  render(<QuizV2Error code="QUIZ_V2_GENERATION_FAILED" onRetry={vi.fn()} onSetup={vi.fn()} />);
  const title = screen.getByTestId("quiz-v2-error-title");
  expect(title.tagName).toBe("H2");
  expect(title).toHaveClass("h-serif", "text-2xl");
  expect(screen.getByTestId("quiz-v2-error-body")).toHaveClass("text-text-dim");
  expect(screen.getByTestId("quiz-v2-error-retry")).toHaveClass("btn--primary");
  expect(screen.getByTestId("quiz-v2-error-setup")).not.toHaveClass("btn--primary");
  // No hand-drawn empty state.
  expect(screen.getByTestId("quiz-v2-error").className).not.toContain("empty-state");
});

it("makes the one way out the primary when a retry cannot work", () => {
  render(<QuizV2Error code="QUIZ_V2_NOT_ENOUGH_ITEMS" onRetry={vi.fn()} onSetup={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-error-setup")).toHaveClass("btn--primary");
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

it("says how far they are, and that it is saved", () => {
  // The fear that stops a student leaving is losing the eight questions
  // they have already done.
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
  const dialog = screen.getByRole("dialog");
  expect(dialog).toHaveAccessibleName("This quiz is open in another tab");
  expect(screen.getByTestId("quiz-v2-stale-dialog")).toHaveTextContent("Your answers are saved");
  // No close button, no Cancel: one button.
  expect(dialog.querySelectorAll("button")).toHaveLength(1);
  expect(screen.getByTestId("quiz-v2-stale-reload")).toHaveClass("btn--primary");
  fireEvent.click(screen.getByTestId("quiz-v2-stale-reload"));
  expect(onReload).toHaveBeenCalledTimes(1);
});

it("counts from nought on the first question", () => {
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
  // The house dialog's own title, not a hand-styled heading in the body.
  expect(dialog).toHaveAccessibleName("Leave this quiz?");
  expect(screen.getByRole("heading", { name: "Leave this quiz?" })).toBeInTheDocument();
});

it("has the standard foot: ghost Cancel, then the primary, and no second close", () => {
  render(<QuizV2LeaveDialog onLeave={vi.fn()} onStay={vi.fn()} />);
  const buttons = [...screen.getByRole("dialog").querySelectorAll("button")];
  expect(buttons.map((b) => b.textContent)).toEqual(["Keep going", "Leave"]);
  expect(buttons[0]).toHaveClass("btn--ghost");
  // Nothing is destroyed by leaving, so it is the plain primary.
  expect(buttons[1]).toHaveClass("btn--primary");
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

// ── which screen the state means ──────────────────────────────────

it("draws a session's page as opening until the session has been read", () => {
  // There is no Setup on this route: the student did not come to this URL
  // to choose anything.
  expect(screenOf({ error: null, phase: "loading" })).toBe("opening");
});

it("shows Building when the next question is still being written", () => {
  // Handoff §10.3: before the first question exists, or when the student
  // has caught up with the writer.
  expect(screenOf({ error: null, phase: "building" })).toBe("loading");
});

it("shows the error screen above everything else", () => {
  // A failure mid-session must not be hidden behind the question.
  expect(screenOf({ error: { code: "x" }, phase: "answering" })).toBe(
    "error",
  );
});

it("shows the summary when the session is done", () => {
  expect(screenOf({ error: null, phase: "summary" })).toBe("summary");
});

it("treats every answering phase as the session", () => {
  for (const phase of ["answering", "feedback"]) {
    expect(screenOf({ error: null, phase })).toBe("session");
  }
});

it("holds Building between the rounds, while the retry questions are chosen", () => {
  // §9.3: no intro. The retry questions follow the main round, and the
  // only thing in between is the wait for the server to say which.
  expect(screenOf({ error: null, phase: "retry-wait" })).toBe(
    "loading",
  );
});

it("holds a built quiz on Building until it has been started", () => {
  // No confirm screen: the quiz opens on question 1 once the start is in.
  expect(screenOf({ error: null, phase: "building" })).toBe("loading");
});
