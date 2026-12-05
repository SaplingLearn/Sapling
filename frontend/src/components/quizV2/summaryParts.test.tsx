// @vitest-environment jsdom
/**
 * The summary's four drawn pieces (Phase 3b step 26).
 *
 * A student reaching this screen has one question — *did that work?* —
 * and these answer different halves of it. What is worth testing is the
 * places where a drawing could lie: an unanswered question coloured as a
 * wrong one, a gain that disappears into the bar it was added to, a
 * mastered concept whose meter still looks short, or a chart nobody using
 * a screen reader can read at all.
 */
import { cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it } from "vitest";

import { twStyle } from "@/test-utils/twStyle";

import { AnswerSquares, Confetti, MasteryRow, SummaryStats, TimeChart } from "./summaryParts";

afterEach(() => cleanup());

// ── the answer squares ──────────────────────────────────────────────────────

it("labels every square, so the run is readable without colour", () => {
  render(<AnswerSquares marks={["correct", "partial", "wrong", "unanswered"]} />);
  expect(screen.getByTestId("quiz-v2-square-1")).toHaveAccessibleName("Question 1: right");
  expect(screen.getByTestId("quiz-v2-square-2")).toHaveAccessibleName("Question 2: partly right");
  expect(screen.getByTestId("quiz-v2-square-3")).toHaveAccessibleName("Question 3: wrong");
  expect(screen.getByTestId("quiz-v2-square-4")).toHaveAccessibleName("Question 4: not answered");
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

it("says nothing where there is no caption", () => {
  render(<AnswerSquares marks={["correct"]} />);
  expect(screen.queryByTestId("quiz-v2-squares-caption")).toBeNull();
});

// ── the stats ───────────────────────────────────────────────────────────────

it("draws each headline number with its own label", () => {
  render(
    <SummaryStats
      stats={[
        { icon: "art-check", value: "9 of 12", label: "right", testid: "s-score" },
        { icon: "clock", value: "14:02", label: "spent", testid: "s-time" },
      ]}
    />,
  );
  expect(screen.getByTestId("s-score")).toHaveTextContent("9 of 12");
  expect(screen.getByTestId("s-time")).toHaveTextContent("14:02");
});

// ── the mastery meter ───────────────────────────────────────────────────────

it("draws the gain as its own segment", () => {
  // A single bar sliding from 55% to 60% shows a number changing; two
  // segments show what the session was worth.
  const { container } = render(<MasteryRow name="Mitosis" before={0.55} after={0.6} testid="m" />);
  const [base, gain] = Array.from(container.querySelectorAll<HTMLElement>("[role=img] > span"));
  expect(parseFloat(base.style.width)).toBeCloseTo(55);
  expect(parseFloat(gain.style.left)).toBeCloseTo(55);
  expect(parseFloat(gain.style.width)).toBeCloseTo(5);
});

it("fills the meter completely at 100%", () => {
  // §9.5: a bar that never quite reaches the end tells a mastered student
  // they are not.
  const { container } = render(<MasteryRow name="Mitosis" before={0.9} after={1} testid="m" />);
  const [base, gain] = Array.from(container.querySelectorAll<HTMLElement>("[role=img] > span"));
  expect(parseFloat(base.style.width) + parseFloat(gain.style.width)).toBeCloseTo(100);
});

it("says the whole movement to a screen reader", () => {
  render(<MasteryRow name="Mitosis" before={0.55} after={0.6} testid="m" />);
  expect(screen.getByRole("img")).toHaveAccessibleName("Mitosis: 55% to 60%");
});

it("never alarms about mastery going down", () => {
  // Decay and a wrong answer are both ordinary. Red here teaches a
  // student to avoid the quiz.
  render(<MasteryRow name="Mitosis" before={0.6} after={0.55} testid="m" />);
  const delta = screen.getByText("-5");
  expect(delta.className).not.toContain("err");
});

it("draws no delta when nothing moved", () => {
  render(<MasteryRow name="Mitosis" before={0.6} after={0.6} testid="m" />);
  expect(screen.queryByText("+0")).toBeNull();
});

it("marks crossing into mastery, once", () => {
  const { rerender } = render(
    <MasteryRow name="Mitosis" before={0.85} after={0.92} leveled testid="m" />,
  );
  expect(screen.getByTestId("quiz-v2-leveled")).toBeInTheDocument();
  rerender(<MasteryRow name="Mitosis" before={0.92} after={0.95} testid="m" />);
  expect(screen.queryByTestId("quiz-v2-leveled")).toBeNull();
});

// ── the time chart ──────────────────────────────────────────────────────────

it("labels every bar, because a chart is unreadable to a screen reader", () => {
  render(<TimeChart perItem={[12_000, 40_000]} total="0:52" />);
  expect(screen.getByLabelText("Question 1: 12 seconds")).toBeInTheDocument();
  expect(screen.getByLabelText("Question 2: 40 seconds")).toBeInTheDocument();
});

it("gives a fast question a short bar rather than no bar", () => {
  // A question answered in two seconds still happened.
  const { container } = render(<TimeChart perItem={[1_000, 200_000]} total="3:21" />);
  const bars = Array.from(container.querySelectorAll<HTMLElement>("[role=img] > span"));
  expect(parseFloat(bars[0].style.height)).toBeGreaterThanOrEqual(4);
  expect(bars[1].style.height).toBe("100%");
});

it("states the session total beside the bars", () => {
  render(<TimeChart perItem={[1_000]} total="3:21" />);
  expect(screen.getByTestId("quiz-v2-time-chart")).toHaveTextContent("3:21");
});

// ── the confetti ────────────────────────────────────────────────────────────

it("never stands between the student and the buttons", () => {
  // It falls over a screen whose whole job is two decisions. A
  // celebration that intercepts a click is a bug wearing a party hat.
  const { container } = render(<Confetti pieces={5} />);
  const layer = container.firstElementChild!;
  expect(layer).toHaveAttribute("aria-hidden", "true");
  expect(layer.className).toContain("pointer-events-none");
});

it("scatters the same way every render", () => {
  // The React Compiler forbids `Math.random()` during render, and a
  // deterministic scatter looks the same to anyone who is not counting.
  const first = render(<Confetti pieces={8} />).container.innerHTML;
  cleanup();
  const second = render(<Confetti pieces={8} />).container.innerHTML;
  expect(first).toBe(second);
});

it("spreads across the width rather than stacking in a column", () => {
  const { container } = render(<Confetti pieces={12} />);
  const lefts = Array.from(container.querySelectorAll<HTMLElement>("span")).map((el) =>
    parseFloat(el.style.left),
  );
  expect(new Set(lefts).size).toBe(lefts.length);
  expect(Math.max(...lefts) - Math.min(...lefts)).toBeGreaterThan(50);
});

