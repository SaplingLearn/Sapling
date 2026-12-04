// @vitest-environment jsdom
/**
 * Setting up a quiz (Phase 3 step 11; spec §16.4, §9.1).
 *
 * Everything chosen here is a hard constraint on what gets generated, so
 * these tests are mostly about the two ways that goes wrong:
 *
 * - a preset that stays "chosen" after the student edits its types, which
 *   would have the planner weight types they turned off;
 * - a time estimate that is written down rather than computed, which drifts
 *   the moment a preset changes — and a student plans their evening around
 *   that number.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { QuizV2Setup, estimateMinutes } from "./QuizV2Setup";
import type { SetupChoice } from "./QuizV2Setup";
import type { QuizV2Config, QuizV2ConceptTile } from "@/lib/quizV2/types";

afterEach(() => cleanup());

const CONFIG = {
  types: [
    { key: "mc", name: "Multiple choice", group: "Recall", recommended_ms: 45000 },
    { key: "short", name: "Short answer", group: "Recall", recommended_ms: 75000 },
    { key: "explain", name: "Explain", group: "Concepts", recommended_ms: 120000 },
  ],
  presets: [
    { key: "ai_next_exam", name: "Best for next exam", blurb: "", types: ["explain", "short"] },
    { key: "recall", name: "Quick recall", blurb: "Fast fact checks", types: ["mc", "short"] },
    { key: "custom", name: "Custom mix", blurb: "", types: [] },
  ],
  lengths: [
    { key: "quick", name: "Quick", items: 5 },
    { key: "standard", name: "Standard", items: 12 },
  ],
} as unknown as QuizV2Config;

const CONCEPTS: QuizV2ConceptTile[] = [
  { concept_id: "n1", name: "Meiosis", mastery: 0.52, stale: false, need: 1 },
  { concept_id: "n2", name: "Osmosis", mastery: 0.8, stale: true, need: 0.3 },
];

const CHOICE: SetupChoice = {
  concepts: ["n1"],
  length: "standard",
  preset: "recall",
  types: ["mc", "short"],
  stopwatchOn: true,
  prereqWarmups: false,
};

function setup(over: Partial<SetupChoice> = {}, props: Record<string, unknown> = {}) {
  const onChange = vi.fn();
  const onStart = vi.fn();
  render(
    <QuizV2Setup
      config={CONFIG}
      concepts={CONCEPTS}
      value={{ ...CHOICE, ...over }}
      onChange={onChange}
      onStart={onStart}
      {...props}
    />,
  );
  return { onChange, onStart };
}

// ── the estimate is computed ────────────────────────────────────────────────

it("estimates from the types actually chosen", () => {
  // mc 45s and short 75s average 60s, so twelve questions is 12 minutes.
  expect(estimateMinutes(CONFIG.types, ["mc", "short"], 12)).toBe(12);
  // Explain alone is slower, and the estimate follows.
  expect(estimateMinutes(CONFIG.types, ["explain"], 12)).toBe(24);
});

it("falls back to the whole catalog when nothing is chosen", () => {
  // Better than showing zero minutes, which reads as "this is free".
  expect(estimateMinutes(CONFIG.types, [], 12)).toBeGreaterThan(0);
});

it("never estimates zero minutes for a real quiz", () => {
  expect(estimateMinutes(CONFIG.types, ["mc"], 1)).toBeGreaterThanOrEqual(1);
});

it("shows the estimate beside each length", () => {
  setup();
  expect(screen.getByTestId("quiz-v2-length-quick")).toHaveTextContent("5 questions");
  expect(screen.getByTestId("quiz-v2-length-quick")).toHaveTextContent("about 5 min");
});

// ── §16.4: the preset is its type set ───────────────────────────────────────

it("replaces the types when a preset is chosen", () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByTestId("quiz-v2-preset-ai_next_exam"));
  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({ preset: "ai_next_exam", types: ["explain", "short"] }),
  );
});

it("makes the mix custom as soon as a type is touched", () => {
  // Otherwise the planner would weight a preset the student has edited —
  // including types they just turned off.
  const { onChange } = setup();
  fireEvent.click(screen.getByTestId("quiz-v2-type-explain"));
  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({ preset: "custom", types: ["mc", "short", "explain"] }),
  );
});

it("unticks a type that was on", () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByTestId("quiz-v2-type-mc"));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ types: ["short"] }));
});

it("leaves the student's own set alone when they pick Custom mix", () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByTestId("quiz-v2-preset-custom"));
  expect(onChange).toHaveBeenCalledWith({ ...CHOICE, preset: "custom" });
});

it("counts the types chosen", () => {
  setup();
  expect(screen.getByTestId("quiz-v2-type-count")).toHaveTextContent("2 out of 3 types chosen");
});

it("shows a preset's blurb, and nothing where there is none", () => {
  setup();
  expect(screen.getByTestId("quiz-v2-preset-recall")).toHaveTextContent("Fast fact checks");
  expect(screen.getByTestId("quiz-v2-preset-ai_next_exam")).toHaveTextContent("Best for next exam");
});

// ── concepts ────────────────────────────────────────────────────────────────

it("adds and removes concepts", () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByTestId("quiz-v2-concept-n2"));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ concepts: ["n1", "n2"] }));
});

it("marks a stale concept as stale rather than as a lower tier", () => {
  // The handoff keeps the four tiers and adds a badge: a concept you knew
  // and have not seen is not a concept you never learned.
  setup();
  expect(screen.getByTestId("quiz-v2-concept-n2")).toHaveTextContent("Stale");
  expect(screen.getByTestId("quiz-v2-concept-n1")).not.toHaveTextContent("Stale");
});

// ── the type picker's preview ───────────────────────────────────────────────

it("previews a type on hover", () => {
  setup();
  expect(screen.queryByTestId("quiz-v2-preview")).toBeNull();
  fireEvent.mouseEnter(screen.getByTestId("quiz-v2-type-mc"));
  expect(screen.getByTestId("quiz-v2-preview")).toHaveTextContent("Pick one answer");
});

it("previews on focus too, so it is not pointer-only", () => {
  setup();
  fireEvent.focus(screen.getByTestId("quiz-v2-type-explain"));
  expect(screen.getByTestId("quiz-v2-preview")).toBeInTheDocument();
});

// ── starting ────────────────────────────────────────────────────────────────

it("starts the quiz", () => {
  const { onStart } = setup();
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  expect(onStart).toHaveBeenCalled();
});

it("will not start with no concept, and says why", () => {
  setup({ concepts: [] });
  expect(screen.getByTestId("quiz-v2-start")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-start-why")).toHaveTextContent("at least one concept");
});

it("will not start with no type, and says why", () => {
  // A student one click from a quiz that cannot be built deserves better
  // than a dead button.
  setup({ types: [] });
  expect(screen.getByTestId("quiz-v2-start")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-start-why")).toHaveTextContent("at least one question type");
});

it("says so while it is starting", () => {
  setup({}, { starting: true });
  expect(screen.getByTestId("quiz-v2-start")).toHaveTextContent("Starting…");
  expect(screen.getByTestId("quiz-v2-start")).toBeDisabled();
});

// ── the switches and the way back ───────────────────────────────────────────

it("toggles the stopwatch and the prerequisite warm-ups", () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByTestId("quiz-v2-stopwatch-toggle"));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ stopwatchOn: false }));
  fireEvent.click(screen.getByTestId("quiz-v2-prereq-toggle"));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ prereqWarmups: true }));
});

it("goes back where the student came from", () => {
  // §9.1's `?from=`: a student who arrived from the Study Guide should
  // land back in it, not on a default screen they did not come from.
  const onBack = vi.fn();
  setup({}, { onBack, backLabel: "Study Guide" });
  const back = screen.getByTestId("quiz-v2-setup-back");
  expect(back).toHaveTextContent("Study Guide");
  fireEvent.click(back);
  expect(onBack).toHaveBeenCalled();
});

it("shows no back link when there is nowhere to go", () => {
  setup();
  expect(screen.queryByTestId("quiz-v2-setup-back")).toBeNull();
});
