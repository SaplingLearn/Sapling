// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { ConceptCard, SuggestionCard, flagOf, reasonFor, tierOf } from "./ConceptCard";
import { ExamLoading, ExamWhy } from "./ExamPlan";
import { Glyph } from "./Glyph";

afterEach(cleanup);

const tile = (over: Partial<QuizV2ConceptTile> = {}): QuizV2ConceptTile => ({
  concept_id: "c1",
  name: "Meiosis",
  mastery: 0.28,
  stale: false,
  need: 1,
  ...over,
});

it("bands mastery the way the map does", () => {
  expect([0.75, 0.45, 0.1, 0.09].map(tierOf)).toEqual(["mastered", "learning", "struggling", "new"]);
});

it("picks the most urgent flag only", () => {
  expect(flagOf(tile({ misconception: true, stale: true }))?.label).toBe("Weak point");
  expect(flagOf(tile({ stale: true }))?.label).toBe("Going stale");
  expect(flagOf(tile({ mastery: 0 }))?.label).toBe("Ready to learn");
  expect(flagOf(tile())).toBeNull();
});

it("draws the concept's own mark and an icon beside the flag, not a pill", () => {
  render(<ConceptCard tile={tile({ misconception: true })} />);
  const card = screen.getByTestId("quiz-v2-setup-concept-c1");
  expect(card.querySelector("svg.concept-node")).not.toBeNull();
  const flag = screen.getByTestId("quiz-v2-setup-flag-c1");
  expect(flag.querySelector("svg")).not.toBeNull();
  // The tier is the app's chip (`ui/Chip`); the flag never is.
  expect(flag.className).not.toMatch(/rounded-full|\bchip\b/);
  expect(screen.getByTestId("quiz-v2-setup-tier-c1")).toHaveClass("chip");
});

it("fills the mastery bar to the number beside it", () => {
  render(<ConceptCard tile={tile()} />);
  const card = screen.getByTestId("quiz-v2-setup-concept-c1");
  expect(card).toHaveTextContent("28%");
  expect((card.querySelector("[style*='width']") as HTMLElement).style.width).toBe("28%");
});

it("removes a concept with a named button", () => {
  const onRemove = vi.fn();
  render(<ConceptCard tile={tile()} onRemove={onRemove} />);
  fireEvent.click(screen.getByRole("button", { name: "Remove Meiosis" }));
  expect(onRemove).toHaveBeenCalled();
});

it("offers a suggestion with its reason", () => {
  const onAdd = vi.fn();
  render(<SuggestionCard tile={tile({ stale: true })} reason={reasonFor(tile({ stale: true }))} onAdd={onAdd} />);
  const button = screen.getByTestId("quiz-v2-setup-add-c1");
  expect(button).toHaveTextContent("Going stale");
  fireEvent.click(button);
  expect(onAdd).toHaveBeenCalled();
});

it("reasons a plain concept by its tier", () => {
  expect(reasonFor(tile({ mastery: 0.5 }))).toBe("Learning");
});

it("draws the exam reasons and sources, and the loading line", () => {
  render(<ExamWhy plan={{ exam: "Midterm 2", reasons: ["R1"], sources: ["Syllabus"] }} />);
  expect(screen.getByTestId("quiz-v2-type-picker-why")).toHaveTextContent("Based onSyllabus");
  cleanup();
  render(<ExamLoading status="Matching to your weak spots…" />);
  expect(screen.getByRole("status")).toHaveTextContent("Matching to your weak spots…");
});

it("draws nothing for a glyph with no path", () => {
  const { container } = render(<Glyph />);
  expect(container).toBeEmptyDOMElement();
});
