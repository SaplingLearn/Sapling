// @vitest-environment jsdom
/**
 * Building your quiz, and what a finished session adds up to
 * (Phase 3 steps 13 and 14; spec §6.1, §9.5).
 *
 * The loading screen's one hard rule is that it must never claim a step
 * that has not happened. Progress driven by a timer rather than by the
 * server's frames is how a stall becomes a lie — the bar reaches the end,
 * the student waits, and nothing has actually finished.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { QuizV2Loading, STEPS, progressOf, stepIndex } from "./QuizV2Loading";
import { QuizV2Summary } from "./QuizV2Summary";
import type { QuizV2Item, QuizV2Session } from "@/lib/quizV2/types";

afterEach(() => cleanup());

// ── the loading screen (§6.1) ───────────────────────────────────────────────

it("knows the four steps in order", () => {
  expect(STEPS.map((s) => s.key)).toEqual(["read", "concepts", "write", "check"]);
});

it("shows no progress before the first frame", () => {
  // The session exists but nothing has been done yet, and the bar must not
  // imply otherwise.
  expect(progressOf(null)).toBe(0);
  expect(stepIndex(null)).toBe(-1);
});

it("counts a step that has arrived as done", () => {
  // The frame is sent AFTER its work, so "write · 12 questions" means
  // twelve questions exist.
  expect(progressOf("read")).toBe(0.25);
  expect(progressOf("check")).toBe(1);
});

it("ignores a step key it does not know rather than jumping", () => {
  expect(progressOf("nonsense")).toBe(0);
});

it("shows the step and its detail from the stream", () => {
  render(<QuizV2Loading step="concepts" detail="9 concepts" rotateTips={false} />);
  const status = screen.getByTestId("quiz-v2-loading-status");
  expect(status).toHaveTextContent("Finding key concepts");
  expect(status).toHaveTextContent("9 concepts");
});

it("marks only the steps that have happened", () => {
  render(<QuizV2Loading step="concepts" rotateTips={false} />);
  expect(screen.getByTestId("quiz-v2-step-read")).toHaveAttribute("data-done", "true");
  expect(screen.getByTestId("quiz-v2-step-concepts")).toHaveAttribute("data-done", "true");
  expect(screen.getByTestId("quiz-v2-step-write")).not.toHaveAttribute("data-done");
});

it("tells assistive tech it is working and how far along", () => {
  render(<QuizV2Loading step="write" rotateTips={false} />);
  const bar = screen.getByRole("progressbar");
  expect(bar).toHaveAttribute("aria-valuenow", "75");
});

it("shows a tip as a card, not a banner", () => {
  // A banner reads as a warning; this is the opposite — something worth
  // reading while you wait.
  render(
    <QuizV2Loading
      step="read"
      tips={[{ tag: "BIO 201", text: "Count chromosomes at every stage." }]}
      rotateTips={false}
    />,
  );
  const tip = screen.getByTestId("quiz-v2-tip");
  expect(tip).toHaveTextContent("Tip · BIO 201");
  expect(tip).toHaveTextContent("Count chromosomes");
  expect(tip.tagName).toBe("ASIDE");
});

it("shows no tip card when there are no tips", () => {
  render(<QuizV2Loading step="read" rotateTips={false} />);
  expect(screen.queryByTestId("quiz-v2-tip")).toBeNull();
});

it("names where the questions are coming from", () => {
  render(<QuizV2Loading step="read" source="From Lecture 7 · Cell Division" rotateTips={false} />);
  expect(screen.getByTestId("quiz-v2-loading-source")).toHaveTextContent("Lecture 7");
});

it("offers a way out of a generation that is taking too long", () => {
  const onLeave = vi.fn();
  render(<QuizV2Loading step="read" onLeave={onLeave} rotateTips={false} />);
  fireEvent.click(screen.getByTestId("quiz-v2-loading-leave"));
  expect(onLeave).toHaveBeenCalled();
});

// ── the summary (§9.5) ──────────────────────────────────────────────────────

const SESSION = {
  id: "qs_1",
  elapsed_ms: 2292000,
  budget_ms: 2700000,
  xp_delta: 186,
} as unknown as QuizV2Session;

function answered(id: string, outcome: string, credit: number): QuizV2Item {
  return {
    id,
    responses: [
      {
        id: `r-${id}`,
        item_id: id,
        round: "main",
        attempt: 1,
        outcome,
        credit,
        hints_used: 1,
        time_ms: 30000,
        grader: "deterministic",
        wager: "fairly",
      },
    ],
  } as unknown as QuizV2Item;
}

const ITEMS = [
  answered("i1", "correct", 1),
  answered("i2", "partial", 0.5),
  answered("i3", "wrong", 0),
];

it("leads with the score and the marks", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  const score = screen.getByTestId("quiz-v2-summary-score");
  expect(score).toHaveTextContent("50%");
  expect(score).toHaveTextContent("1.5 of 3 marks");
});

it("shows partial marks honestly rather than rounding them away", () => {
  // "2 of 3" when the truth is 1.5 is a number a student can disprove by
  // adding up their own feedback cards.
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.getByTestId("quiz-v2-summary-score")).not.toHaveTextContent("2 of 3");
});

it("draws a square per question, and says what each one means", () => {
  // Reading twelve squares is faster than reading twelve rows, and the
  // shape of the run is the thing a student wants — but a colour alone
  // says nothing to a screen reader, so each one is labelled.
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.getByTestId("quiz-v2-squares").children).toHaveLength(3);
  expect(screen.getByTestId("quiz-v2-square-1")).toHaveAccessibleName(/Question 1: \w/);
});

it("reports the time against the budget", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.getByTestId("quiz-v2-summary-time")).toHaveTextContent("1:30");
  expect(screen.getByTestId("quiz-v2-summary-time")).toHaveTextContent("of 45:00 suggested");
});

it("reports hints and confidence together", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  const hints = screen.getByTestId("quiz-v2-summary-hints");
  expect(hints).toHaveTextContent("3");
  expect(hints).toHaveTextContent("fairly sure");
});

it("hides XP when the flag is off", () => {
  // §9.4: absent, not zero.
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.queryByTestId("quiz-v2-summary-xp")).toBeNull();
});

it("shows XP when it is on", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} xpEnabled />);
  expect(screen.getByTestId("quiz-v2-summary-xp")).toHaveTextContent("+186 XP");
});

it("shows the mastery meters the caller supplies", () => {
  // The learner model's numbers, never something the client computes.
  render(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      mastery={[{ concept_id: "n1", name: "Meiosis", before: 0.5, after: 1 }]}
    />,
  );
  const row = screen.getByTestId("quiz-v2-summary-mastery-n1");
  expect(row).toHaveTextContent("Meiosis");
  expect(row).toHaveTextContent("100%");
});

it("says what the student learned", () => {
  render(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      learned={[{ name: "Meiosis", text: "You can now tell meiosis I from meiosis II." }]}
    />,
  );
  expect(screen.getByTestId("quiz-v2-learned")).toHaveTextContent("meiosis I from meiosis II");
});

it("offers the ways onward the handoff lists", () => {
  const onGraph = vi.fn();
  const onHub = vi.fn();
  render(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      onGraph={onGraph}
      onStudyGuide={vi.fn()}
      onHub={onHub}
      onRetry={vi.fn()}
    />,
  );
  expect(screen.getByTestId("quiz-v2-summary-retry")).toHaveTextContent("Retry what you missed");
  fireEvent.click(screen.getByTestId("quiz-v2-summary-graph"));
  expect(onGraph).toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("quiz-v2-summary-hub"));
  expect(onHub).toHaveBeenCalled();
});

it("does not congratulate", () => {
  // A summary that says "Great job!" after 34 of 50 is talking past the
  // student. The numbers are the praise when they are good.
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  const text = screen.getByTestId("quiz-v2-summary").textContent ?? "";
  expect(text).not.toMatch(/great job|well done|awesome|amazing/i);
});

// ── the summary's next step (step 11b; §19.3.6) ─────────────────────────────

it("offers the exits the backend decided this result earns", () => {
  render(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      handoffs={[
        { key: "tutor", label: "Learn Meiosis", href: "/learn?concept=n1", testId: "quiz-v2-summary-tutor-link" },
      ]}
    />,
  );
  const link = screen.getByTestId("quiz-v2-summary-tutor-link");
  expect(link).toHaveTextContent("Learn Meiosis");
  expect(link).toHaveAttribute("href", "/learn?concept=n1");
});

it("offers no next step when nothing became evidence", () => {
  // §19.3.6: sending a student to repair a concept the quiz did not
  // measure would be acting on a number we do not have. The backend sends
  // no exits, and the summary shows none rather than inventing one.
  render(<QuizV2Summary session={SESSION} items={ITEMS} handoffs={[]} />);
  expect(screen.queryByTestId("quiz-v2-summary-handoffs")).toBeNull();
});
