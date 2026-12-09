// @vitest-environment jsdom
/**
 * Quick review's finish screen (`16-review-done`). Everything it shows is a
 * prop; what the session cannot supply must draw nothing, and the frame's
 * "no wager, no XP lost" must never come back.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { QuizV2ReviewDone, type QuizV2ReviewDoneResult } from "./QuizV2ReviewDone";

afterEach(() => cleanup());

const results: QuizV2ReviewDoneResult[] = [
  { concept: "Mitosis", prompt: "What holds sister chromatids together?", rating: "correct", next: "In 5 days" },
  { concept: "Osmosis", rating: "missed", next: "In 2 days" },
  { concept: "Cell cycle", rating: "correct" },
  { concept: "Organelles", rating: "correct" },
  { concept: "Membrane", rating: "correct" },
];

it("counts the answers from the results", () => {
  render(<QuizV2ReviewDone results={results} />);
  expect(screen.getByTestId("quiz-v2-review-done-caption")).toHaveTextContent("4 correct · 1 missed");
  expect(screen.getByTestId("quiz-v2-review-done-pct")).toHaveTextContent("80%");
  expect(screen.getByTestId("quiz-v2-review-done-square-1")).toHaveAccessibleName("Osmosis Missed");
});

it("draws nothing it has no source for", () => {
  render(<QuizV2ReviewDone results={[{ concept: "Mitosis", rating: "correct" }]} />);
  for (const id of ["xp", "time", "fresh", "comeback", "look", "footer"]) {
    if (id === "footer") continue;
    expect(screen.queryByTestId(`quiz-v2-review-done-${id}`)).toBeNull();
  }
  expect(screen.getByTestId("quiz-v2-review-done-eyebrow")).toHaveTextContent("Quick review");
});

it("shows signed XP: a loss is a loss", () => {
  render(<QuizV2ReviewDone results={results} xp={40} courseLabel="BIO 201" />);
  expect(screen.getByTestId("quiz-v2-review-done-xp")).toHaveTextContent("+40 XP");
  expect(screen.getByTestId("quiz-v2-review-done-eyebrow")).toHaveTextContent("BIO 201 · Quick review");
  cleanup();
  render(<QuizV2ReviewDone results={results} xp={-12} />);
  expect(screen.getByTestId("quiz-v2-review-done-xp")).toHaveTextContent("−12 XP");
});

it("shows time, kept-fresh and when each comes back when given", () => {
  render(<QuizV2ReviewDone results={results} minutes={6} keptFresh={4} />);
  expect(screen.getByTestId("quiz-v2-review-done-time")).toHaveTextContent("6 min");
  expect(screen.getByTestId("quiz-v2-review-done-fresh")).toHaveTextContent("4 of 5");
  expect(screen.getByTestId("quiz-v2-review-done-row-0")).toHaveTextContent("In 5 days");
  expect(screen.getByTestId("quiz-v2-review-done-row-1")).toHaveTextContent("Missed");
});

it("offers the closer look and its quiz only with both pieces", () => {
  const onQuizConcept = vi.fn();
  render(
    <QuizV2ReviewDone results={results} closerLook="You picked the same answer again." closerLookConcept="Osmosis" onQuizConcept={onQuizConcept} />,
  );
  expect(screen.getByTestId("quiz-v2-review-done-look")).toHaveTextContent("Osmosis. You picked the same answer again.");
  fireEvent.click(screen.getByTestId("quiz-v2-review-done-quiz"));
  expect(onQuizConcept).toHaveBeenCalled();
  cleanup();
  render(<QuizV2ReviewDone results={results} closerLook="text only" />);
  expect(screen.queryByTestId("quiz-v2-review-done-look")).toBeNull();
});

it("wires the three footer buttons and never promises no XP loss", () => {
  const fns = { a: vi.fn(), b: vi.fn(), c: vi.fn() };
  render(<QuizV2ReviewDone results={results} xp={10} onBackToLauncher={fns.a} onOpenStudyGuide={fns.b} onBackToHub={fns.c} />);
  fireEvent.click(screen.getByTestId("quiz-v2-review-done-launcher"));
  fireEvent.click(screen.getByTestId("quiz-v2-review-done-guide"));
  fireEvent.click(screen.getByTestId("quiz-v2-review-done-hub"));
  expect(fns.a).toHaveBeenCalled();
  expect(fns.b).toHaveBeenCalled();
  expect(fns.c).toHaveBeenCalled();
  expect(screen.getByTestId("quiz-v2-review-done").textContent).not.toMatch(/no wager|no xp lost/i);
});
