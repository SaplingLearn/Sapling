// @vitest-environment jsdom
/**
 * Quick reviews' list (`Quick Reviews.dc.html`). Two owner decisions are
 * pinned here because the reference says otherwise: the frame's "No wager,
 * no XP lost" must not appear (a review asks for a wager and moves XP both
 * ways), and the plan's backlog is never overstated.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { QuizV2Reviews, type QuizV2ReviewPlan } from "./QuizV2Reviews";

afterEach(() => cleanup());

const plan = (over: Partial<QuizV2ReviewPlan> = {}): QuizV2ReviewPlan => ({
  due: [
    { concept_id: "c1", name: "Osmosis", mastery: 0.62, misconception: true, prompt: "A red blood cell is placed in pure water.", source: "Lecture 5, slide 11" },
    { concept_id: "c2", name: "Mitosis", mastery: 0.36 },
  ],
  due_total: 2,
  upcoming: [],
  questions: 5,
  minutes: 6,
  ...over,
});

it("headlines the count and time, without the old wager line", () => {
  render(<QuizV2Reviews plan={plan()} onStart={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-reviews-meta")).toHaveTextContent("5 questions · about 6 minutes");
  expect(screen.getByTestId("quiz-v2-reviews-card")).toHaveTextContent("Answer them like any quiz question.");
  expect(screen.getByTestId("quiz-v2-reviews").textContent).not.toMatch(/no wager|no xp lost/i);
});

it("starts the review on the due concepts", () => {
  const onStart = vi.fn();
  render(<QuizV2Reviews plan={plan()} onStart={onStart} />);
  fireEvent.click(screen.getByTestId("quiz-v2-reviews-start"));
  expect(onStart).toHaveBeenCalledWith(["c1", "c2"]);
});

it("leads a row with the prompt when there is one, else the concept", () => {
  render(<QuizV2Reviews plan={plan()} onStart={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-reviews-item-0")).toHaveTextContent("Osmosis · Lecture 5, slide 11");
  expect(screen.getByTestId("quiz-v2-reviews-prompt-1")).toHaveTextContent("Mitosis");
});

it("states the backlog only when the review does not clear it", () => {
  const { rerender } = render(<QuizV2Reviews plan={plan()} onStart={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-reviews-backlog")).toBeNull();
  rerender(<QuizV2Reviews plan={plan({ due_total: 9 })} onStart={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-reviews-backlog")).toHaveTextContent("2 of 9 concepts due");
});

it("says nothing is due as good news", () => {
  render(<QuizV2Reviews plan={plan({ due: [], due_total: 0 })} onStart={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-reviews-empty")).toHaveTextContent("Nothing due right now");
});
