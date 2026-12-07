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
import { act, cleanup, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { twStyle } from "@/test-utils/twStyle";

const reduced = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/usePrefersReducedMotion", () => ({
  usePrefersReducedMotion: () => reduced.value,
}));

import {
  AnswerSquares,
  Confetti,
  MasteryRow,
  SummaryStats,
  SummaryXp,
  TimeChart,
  useSettled,
} from "./summaryParts";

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

it("draws a fix on retry in gold, apart from a first-time right answer", () => {
  render(<AnswerSquares marks={["correct"]} retryMarks={["correct"]} />);
  const first = twStyle(screen.getByTestId("quiz-v2-square-1")).backgroundColor;
  const fixed = twStyle(screen.getByTestId("quiz-v2-square-retry-1")).backgroundColor;
  expect(fixed).not.toBe(first);
});

it("lets the retry squares carry on the main round's landing order", () => {
  render(<AnswerSquares marks={["wrong", "wrong"]} retryMarks={["correct"]} />);
  expect(screen.getByTestId("quiz-v2-square-1").style.animationDelay).toBe("400ms");
  expect(screen.getByTestId("quiz-v2-square-retry-1").style.animationDelay).toBe("560ms");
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

it("draws a glyph the icon set does not have from its own path", () => {
  const { container } = render(
    <SummaryStats stats={[{ path: "M5 12h14", value: "1", label: "Skipped", testid: "s-skip" }]} />,
  );
  expect(container.querySelector("svg path")).toHaveAttribute("d", "M5 12h14");
});

// ── the net XP ──────────────────────────────────────────────────────────────

it("counts up from nothing to the session's XP, once settled", () => {
  vi.useFakeTimers();
  const { rerender } = render(<SummaryXp total={60} settled={false} />);
  const el = screen.getByTestId("quiz-v2-summary-xp");
  expect(el.querySelector("[aria-hidden=true]:not(svg)")).toHaveTextContent("+0 XP");
  rerender(<SummaryXp total={60} settled />);
  act(() => {
    vi.advanceTimersByTime(30);
  });
  expect(el.querySelector("[aria-hidden=true]:not(svg)")).toHaveTextContent("+10 XP");
  act(() => {
    vi.advanceTimersByTime(3000);
  });
  expect(el.querySelector("[aria-hidden=true]:not(svg)")).toHaveTextContent("+60 XP");
});

it("tells a screen reader the final total, not each step of the count", () => {
  render(<SummaryXp total={60} settled={false} />);
  expect(screen.getByTestId("quiz-v2-summary-xp").querySelector(".sr-only")).toHaveTextContent(
    "+60 XP",
  );
});

it("shows a net loss as a signed grey number, never red", () => {
  reduced.value = true;
  render(<SummaryXp total={-12} settled />);
  const el = screen.getByTestId("quiz-v2-summary-xp");
  expect(el).toHaveTextContent("\u221212 XP");
  expect(el.className).toContain("text-text-muted");
  expect(el.className).not.toMatch(/err|struggle|red/);
});

it("still shows a session that netted nothing", () => {
  reduced.value = true;
  render(<SummaryXp total={0} settled />);
  expect(screen.getByTestId("quiz-v2-summary-xp")).toHaveTextContent("+0 XP");
});

it("jumps straight to the total under reduced motion", () => {
  reduced.value = true;
  render(<SummaryXp total={60} settled={false} />);
  expect(screen.getByTestId("quiz-v2-summary-xp")).toHaveTextContent("+60 XP");
});

// ── the settle delay ────────────────────────────────────────────────────────

function Settled() {
  return <output data-testid="settled">{String(useSettled())}</output>;
}

it("waits 350ms before the bars and numbers start", () => {
  vi.useFakeTimers();
  render(<Settled />);
  expect(screen.getByTestId("settled")).toHaveTextContent("false");
  act(() => {
    vi.advanceTimersByTime(350);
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
  const [, gain] = Array.from(container.querySelectorAll<HTMLElement>("[role=img] > span"));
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

// ── the time chart ──────────────────────────────────────────────────────────

const BARS = [
  { ms: 27_000, aimMs: 45_000, name: "Q1 Multiple choice" },
  { ms: 250_000, aimMs: 180_000, name: "Q2 Case study" },
];

it("labels every bar, because a chart is unreadable to a screen reader", () => {
  render(<TimeChart bars={BARS} total="4:37" />);
  expect(
    screen.getByLabelText("Q1 Multiple choice: 0:27, recommended 0:45"),
  ).toBeInTheDocument();
  expect(
    screen.getByLabelText("Q2 Case study: 4:10, recommended 3:00, over"),
  ).toBeInTheDocument();
});

it("draws a bar over its recommended time in coral and the rest in green", () => {
  const { container } = render(<TimeChart bars={BARS} total="4:37" />);
  const [fine, over] = Array.from(container.querySelectorAll<HTMLElement>("[role=img] > span"));
  expect(twStyle(fine).backgroundColor).not.toBe(twStyle(over).backgroundColor);
  expect(over.className).toContain("bg-state-struggle");
  expect(fine.className).toContain("bg-state-mastery");
});

it("scales the bars to the tallest, with a margin, against the recommended times too", () => {
  const { container } = render(<TimeChart bars={BARS} total="4:37" />);
  const [fine, over] = Array.from(container.querySelectorAll<HTMLElement>("[role=img] > span"));
  expect(parseFloat(over.style.height)).toBeCloseTo((250 / (250 * 1.08)) * 100, 1);
  expect(parseFloat(fine.style.height)).toBeCloseTo((27 / (250 * 1.08)) * 100, 1);
});

it("draws the bars at nothing until the screen has settled", () => {
  const { container } = render(<TimeChart bars={BARS} total="4:37" settled={false} />);
  const [fine] = Array.from(container.querySelectorAll<HTMLElement>("[role=img] > span"));
  expect(fine.style.height).toBe("0%");
});

it("labels every bar up to fourteen, then Q1 and every fifth", () => {
  const many = Array.from({ length: 15 }, (_, i) => ({ ms: 1000, aimMs: 2000, name: `Q${i + 1} x` }));
  const { container, rerender } = render(<TimeChart bars={many} total="0:15" />);
  const axis = () =>
    Array.from(container.querySelectorAll("[aria-hidden=true] > span")).map((el) => el.textContent);
  expect(axis().filter(Boolean)).toEqual(["Q1", "Q5", "Q10", "Q15"]);
  rerender(<TimeChart bars={many.slice(0, 14)} total="0:14" />);
  expect(axis().filter(Boolean)).toHaveLength(14);
});

it("states the session total beside the bars, and the note under them", () => {
  render(<TimeChart bars={BARS} total="3:21" note="Over the recommended time on 1 of 2" />);
  expect(screen.getByTestId("quiz-v2-time-chart")).toHaveTextContent("3:21");
  expect(screen.getByTestId("quiz-v2-time-note")).toHaveTextContent(
    "Over the recommended time on 1 of 2",
  );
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


it("is skipped under reduced motion", () => {
  reduced.value = true;
  const { container } = render(<Confetti pieces={5} />);
  expect(container).toBeEmptyDOMElement();
});
