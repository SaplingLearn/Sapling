// @vitest-environment jsdom
/**
 * The summary's two drawn pieces (Phase 3b step 26).
 *
 * A student reaching this screen has one question — *did that work?* —
 * and these answer different halves of it. What is worth testing is the
 * places where a drawing could lie: an unanswered question coloured as a
 * wrong one, a gain that disappears into the bar it was added to, a
 * mastered concept whose meter still looks short, or a meter nobody using
 * a screen reader can read at all.
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { twStyle } from "@/test-utils/twStyle";

const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/usePrefersReducedMotion", () => ({
  usePrefersReducedMotion: () => reduced.value,
}));

import { AnswerSquares, MasteryRow, SETTLE_MS, useSettled } from "./summaryParts";

beforeEach(() => {
  reduced.value = false;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

// ── the answer squares ──────────────────────────────────────────────────────

it("labels every square, so the run is readable without colour", () => {
  render(<AnswerSquares marks={["correct", "partial", "wrong", "unanswered"]} />);
  expect(screen.getByTestId("quiz-v2-square-1")).toHaveAccessibleName("Question 1: right");
  expect(screen.getByTestId("quiz-v2-square-2")).toHaveAccessibleName("Question 2: partly right");
  expect(screen.getByTestId("quiz-v2-square-3")).toHaveAccessibleName("Question 3: wrong");
  expect(screen.getByTestId("quiz-v2-square-4")).toHaveAccessibleName("Question 4: not answered");
  // The same words on hover, for a pointer.
  expect(screen.getByTestId("quiz-v2-square-2")).toHaveAttribute("title", "Question 2: partly right");
});

it("gives each answered square a mark of its own, and an unanswered one none", () => {
  // Right, partly and wrong must differ in shape, not only in colour.
  render(<AnswerSquares marks={["correct", "partial", "wrong", "unanswered"]} />);
  const drawing = (n: number) => screen.getByTestId(`quiz-v2-square-${n}`).innerHTML;
  expect(new Set([1, 2, 3, 4].map(drawing)).size).toBe(4);
  expect(drawing(4)).toBe("");
});

it("paints the squares in the app's verdict colours", () => {
  render(<AnswerSquares marks={["correct", "partial", "wrong"]} retryMarks={["correct"]} />);
  expect(screen.getByTestId("quiz-v2-square-1").className).toContain("bg-positive");
  expect(screen.getByTestId("quiz-v2-square-2").className).toContain("bg-warn");
  expect(screen.getByTestId("quiz-v2-square-3").className).toContain("bg-state-struggle");
  expect(screen.getByTestId("quiz-v2-square-retry-1").className).toContain("bg-state-progress");
});

it("does not colour an unanswered question as a wrong one", () => {
  // They are different facts, and conflating them tells a student they
  // got something wrong that they never attempted.
  render(<AnswerSquares marks={["wrong", "unanswered"]} />);
  const wrong = twStyle(screen.getByTestId("quiz-v2-square-1")).backgroundColor;
  const skipped = twStyle(screen.getByTestId("quiz-v2-square-2")).backgroundColor;
  expect(skipped).not.toBe(wrong);
});

it("keeps the retry round on its own side of a divider", () => {
  // Those are second attempts at questions already counted; blending them
  // would let the quiz mark its own homework.
  render(<AnswerSquares marks={["wrong", "correct"]} retryMarks={["correct"]} />);
  expect(screen.getByTestId("quiz-v2-square-retry-1")).toHaveAccessibleName("Retry 1: right");
  expect(screen.getByTestId("quiz-v2-squares").children).toHaveLength(4); // 2 + divider + 1
});

it("draws a fix on retry in amber, apart from a first-time right answer", () => {
  render(<AnswerSquares marks={["correct"]} retryMarks={["correct"]} />);
  const first = twStyle(screen.getByTestId("quiz-v2-square-1")).backgroundColor;
  const fixed = twStyle(screen.getByTestId("quiz-v2-square-retry-1")).backgroundColor;
  expect(fixed).not.toBe(first);
});

// ── the settle delay ────────────────────────────────────────────────────────

function Settled() {
  return <output data-testid="settled">{String(useSettled())}</output>;
}

it("waits out the screen's entrance before the meters grow", () => {
  vi.useFakeTimers();
  render(<Settled />);
  expect(screen.getByTestId("settled")).toHaveTextContent("false");
  act(() => {
    vi.advanceTimersByTime(SETTLE_MS);
  });
  expect(screen.getByTestId("settled")).toHaveTextContent("true");
});

it("does not wait at all under reduced motion", () => {
  reduced.value = true;
  render(<Settled />);
  expect(screen.getByTestId("settled")).toHaveTextContent("true");
});

// ── the mastery meter ───────────────────────────────────────────────────────

it("draws the gain as its own segment", () => {
  // A single bar sliding from 55% to 60% shows a number changing; two
  // segments show what the session was worth.
  const { container } = render(<MasteryRow name="Mitosis" before={0.55} after={0.6} testid="m" />);
  const [base, gain] = Array.from(container.querySelectorAll<HTMLElement>("[role=progressbar] > span"));
  expect(parseFloat(base.style.width)).toBeCloseTo(55);
  expect(parseFloat(gain.style.left)).toBeCloseTo(55);
  expect(parseFloat(gain.style.width)).toBeCloseTo(5);
});

it("fills the meter completely at 100%", () => {
  // §9.5: a bar that never quite reaches the end tells a mastered student
  // they are not.
  const { container } = render(<MasteryRow name="Mitosis" before={0.9} after={1} testid="m" />);
  const [base, gain] = Array.from(container.querySelectorAll<HTMLElement>("[role=progressbar] > span"));
  expect(parseFloat(base.style.width) + parseFloat(gain.style.width)).toBeCloseTo(100);
});

it("says the whole movement to a screen reader", () => {
  render(<MasteryRow name="Mitosis" before={0.55} after={0.6} testid="m" />);
  const bar = screen.getByRole("progressbar");
  expect(bar).toHaveAccessibleName("Mitosis: 55% to 60%");
  expect(bar).toHaveAttribute("aria-valuenow", "60");
  expect(bar).toHaveAttribute("aria-valuemin", "0");
  expect(bar).toHaveAttribute("aria-valuemax", "100");
});

it("draws the house bar: a 6px track", () => {
  render(<MasteryRow name="Mitosis" before={0.55} after={0.6} testid="m" />);
  expect(screen.getByRole("progressbar")).toHaveTwStyle({ height: "6px" });
});

it("names the tier the way the knowledge map does", () => {
  // `tierFor`'s bands, `TIER_LABEL`'s words: 0.6 is Learning there too.
  const { rerender } = render(<MasteryRow name="Mitosis" before={0.55} after={0.6} testid="m" />);
  expect(screen.getByTestId("m")).toHaveTextContent("Learning · was 55%");
  rerender(<MasteryRow name="Mitosis" before={0.9} after={0.96} testid="m" />);
  expect(screen.getByTestId("m")).toHaveTextContent("Mastered · was 90%");
});

it("never alarms about mastery going down", () => {
  // Decay and a wrong answer are both ordinary. Red here teaches a
  // student to avoid the quiz.
  render(<MasteryRow name="Mitosis" before={0.6} after={0.55} testid="m" />);
  const delta = screen.getByText("\u22125 pts");
  expect(delta.className).not.toMatch(/err|struggle/);
  expect(delta.className).toContain("text-text-muted");
});

it("says Steady, in grey, when nothing moved", () => {
  // Owner decision (takeover §10b): never a gap where the change would be.
  render(<MasteryRow name="Mitosis" before={0.6} after={0.6} testid="m" />);
  expect(screen.queryByText("+0 pts")).toBeNull();
  expect(screen.getByTestId("quiz-v2-steady")).toHaveTextContent("Steady");
});

it("writes a gain in points, in green", () => {
  render(<MasteryRow name="Mitosis" before={0.36} after={0.53} testid="m" />);
  expect(screen.getByText("+17 pts").className).toContain("text-positive");
});

it("draws the gain at nothing until the screen has settled", () => {
  const { container } = render(
    <MasteryRow name="Mitosis" before={0.5} after={0.6} settled={false} testid="m" />,
  );
  const [, gain] = Array.from(container.querySelectorAll<HTMLElement>("[role=progressbar] > span"));
  expect(gain.style.width).toBe("0%");
});

it("draws the concept's blob when it has an id", () => {
  const { container } = render(
    <MasteryRow name="Mitosis" before={0.5} after={0.6} conceptId="n1" testid="m" />,
  );
  expect(container.querySelector("svg")).not.toBeNull();
});

it("marks crossing into mastery, once", () => {
  const { rerender } = render(
    <MasteryRow name="Mitosis" before={0.85} after={0.92} leveled testid="m" />,
  );
  expect(screen.getByTestId("quiz-v2-leveled")).toBeInTheDocument();
  rerender(<MasteryRow name="Mitosis" before={0.92} after={0.95} testid="m" />);
  expect(screen.queryByTestId("quiz-v2-leveled")).toBeNull();
});
