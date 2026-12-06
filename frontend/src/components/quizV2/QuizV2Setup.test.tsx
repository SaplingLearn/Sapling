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
 *
 * The picker itself is a modal now (the handoff's), so the type tests open
 * it first. That is not incidental: twenty-six checkboxes on the page was
 * the shape that made "which types am I actually getting" unanswerable.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { QuizV2Setup, estimateMinutes, setupTitle, suggestionsFor } from "./QuizV2Setup";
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

const openPicker = () => fireEvent.click(screen.getByTestId("quiz-v2-open-types"));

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

it("shows how many questions each length is", () => {
  setup();
  expect(screen.getByTestId("quiz-v2-length-quick")).toHaveTextContent("5 questions");
  expect(screen.getByTestId("quiz-v2-length-standard")).toHaveTextContent("12 questions");
});

it("puts the estimate where the stopwatch is decided", () => {
  // The minutes belong beside the switch that turns timing on, not beside
  // each length: a student reading "about 12 min" with the stopwatch off
  // has been told something that does not apply to them.
  setup();
  // The row, not the switch: the switch is the control a journey clicks,
  // and the note is what the student reads beside it.
  expect(screen.getByTestId("quiz-v2-stopwatch-toggle-row")).toHaveTextContent("About 12 min");
  cleanup();
  setup({ stopwatchOn: false });
  expect(screen.getByTestId("quiz-v2-stopwatch-toggle-row")).toHaveTextContent(
    "won't be tracked",
  );
});

it("picks a length", () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByTestId("quiz-v2-length-quick"));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ length: "quick" }));
});

// ── §16.4: the preset is its type set ───────────────────────────────────────

it("names the preset the current set actually is", () => {
  // Not the one that was clicked last: the button is a claim about what the
  // quiz will contain, and a student who edited the mix can see it changed.
  setup();
  expect(screen.getByTestId("quiz-v2-open-types")).toHaveTextContent("Quick recall");
  cleanup();
  setup({ types: ["mc"] });
  expect(screen.getByTestId("quiz-v2-open-types")).toHaveTextContent("Custom mix");
});

it("summarises the types without making the student open the menu", () => {
  setup();
  expect(screen.getByTestId("quiz-v2-type-summary")).toHaveTextContent("2 types");
  expect(screen.getByTestId("quiz-v2-type-summary")).toHaveTextContent("Multiple choice");
});

it("replaces the types when a preset is chosen", () => {
  const { onChange } = setup();
  openPicker();
  fireEvent.click(screen.getByTestId("quiz-v2-preset-ai_next_exam"));
  fireEvent.click(screen.getByTestId("quiz-v2-type-picker-apply"));
  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({ preset: "ai_next_exam", types: ["explain", "short"] }),
  );
});

it("makes the mix custom as soon as a type is touched", () => {
  // Otherwise the planner would weight a preset the student has edited —
  // including types they just turned off.
  const { onChange } = setup();
  openPicker();
  fireEvent.click(screen.getByTestId("quiz-v2-type-explain"));
  fireEvent.click(screen.getByTestId("quiz-v2-type-picker-apply"));
  expect(onChange).toHaveBeenCalledWith(
    expect.objectContaining({ preset: "custom", types: ["mc", "short", "explain"] }),
  );
});

it("calls an edited set by its preset's name when it lands back on one", () => {
  // Set equality, not click history: a student who unticked a type and
  // ticked it back has the preset they started with.
  const { onChange } = setup();
  openPicker();
  fireEvent.click(screen.getByTestId("quiz-v2-type-mc"));
  fireEvent.click(screen.getByTestId("quiz-v2-type-mc"));
  fireEvent.click(screen.getByTestId("quiz-v2-type-picker-apply"));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ preset: "recall" }));
});

it("unticks a type that was on", () => {
  const { onChange } = setup();
  openPicker();
  fireEvent.click(screen.getByTestId("quiz-v2-type-mc"));
  fireEvent.click(screen.getByTestId("quiz-v2-type-picker-apply"));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ types: ["short"] }));
});

it("counts the types chosen, live", () => {
  setup();
  openPicker();
  expect(screen.getByTestId("quiz-v2-type-count")).toHaveTextContent("2 out of 3 types chosen");
  fireEvent.click(screen.getByTestId("quiz-v2-type-explain"));
  expect(screen.getByTestId("quiz-v2-type-count")).toHaveTextContent("3 out of 3 types chosen");
});

it("throws the draft away on Cancel", () => {
  // The whole reason the picker has a draft: Cancel has to put back exactly
  // what was there, not the last thing clicked.
  const { onChange } = setup();
  openPicker();
  fireEvent.click(screen.getByTestId("quiz-v2-type-explain"));
  fireEvent.click(screen.getByTestId("quiz-v2-type-picker-cancel"));
  expect(onChange).not.toHaveBeenCalled();
  expect(screen.queryByTestId("quiz-v2-type-picker")).toBeNull();
});

it("will not apply an empty set", () => {
  setup({ types: [] });
  openPicker();
  expect(screen.getByTestId("quiz-v2-type-picker-apply")).toBeDisabled();
});

it("shows a preset's blurb, and its name where there is none", () => {
  setup();
  openPicker();
  expect(screen.getByTestId("quiz-v2-preset-recall")).toHaveTextContent("Fast fact checks");
  expect(screen.getByTestId("quiz-v2-preset-ai_next_exam")).toHaveTextContent("Best for next exam");
});

it("never offers Custom mix as something to pick", () => {
  // It is what the picker BECOMES, not a choice: a "Custom mix" tile would
  // have to mean "keep what I have", which is what Cancel already does.
  setup();
  openPicker();
  expect(screen.queryByTestId("quiz-v2-preset-custom")).toBeNull();
});

it("says why the exam preset chose what it did", () => {
  // §16.4: with no past paper read, it falls back to the general exam
  // weights AND SAYS SO, rather than quietly downgrading.
  setup({ types: ["explain", "short"] });
  openPicker();
  expect(screen.getByTestId("quiz-v2-type-picker-why")).toHaveTextContent("exam weights");
});

it("badges the types the exam preset contributed", () => {
  setup({ types: ["explain", "short"] });
  openPicker();
  expect(screen.getByTestId("quiz-v2-type-exampick-explain")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-type-exampick-mc")).toBeNull();
});

it("groups the types the way the catalog does", () => {
  setup();
  openPicker();
  const picker = screen.getByTestId("quiz-v2-type-picker");
  expect(picker).toHaveTextContent("Recall");
  expect(picker).toHaveTextContent("Concepts");
});

// ── concepts ────────────────────────────────────────────────────────────────

it("shows what was picked, with its mastery", () => {
  setup();
  const card = screen.getByTestId("quiz-v2-setup-concept-n1");
  expect(card).toHaveTextContent("Meiosis");
  expect(card).toHaveTextContent("52%");
  expect(screen.getByTestId("quiz-v2-setup-tier-n1")).toHaveTextContent("Learning");
});

it("offers the rest as suggestions, with the reason", () => {
  setup();
  expect(screen.getByTestId("quiz-v2-setup-add-n2")).toHaveTextContent("Osmosis");
  expect(screen.getByTestId("quiz-v2-setup-add-n2")).toHaveTextContent("Going stale");
});

it("adds a suggested concept", () => {
  const { onChange } = setup();
  fireEvent.click(screen.getByTestId("quiz-v2-setup-add-n2"));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ concepts: ["n1", "n2"] }));
});

it("removes a concept, but never the last one", () => {
  // A quiz about nothing is not a quiz, and a remove button that empties
  // the screen is a trap.
  const { onChange } = setup({ concepts: ["n1", "n2"] });
  fireEvent.click(screen.getByTestId("quiz-v2-setup-remove-n2"));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ concepts: ["n1"] }));
  cleanup();
  setup({ concepts: ["n1"] });
  expect(screen.queryByTestId("quiz-v2-setup-remove-n1")).toBeNull();
});

it("flags a stale concept without demoting its tier", () => {
  // A concept you knew and have not seen is not a concept you never
  // learned: the tier pill and the flag are different claims.
  setup({ concepts: ["n2"] });
  expect(screen.getByTestId("quiz-v2-setup-tier-n2")).toHaveTextContent("Mastered");
  expect(screen.getByTestId("quiz-v2-setup-flag-n2")).toHaveTextContent("Going stale");
});

it("flags a weak point above everything else", () => {
  // The single most useful reason to pick a concept today.
  render(
    <QuizV2Setup
      config={CONFIG}
      concepts={[{ ...CONCEPTS[0], misconception: true, stale: true }]}
      value={{ ...CHOICE }}
      onChange={vi.fn()}
      onStart={vi.fn()}
    />,
  );
  expect(screen.getByTestId("quiz-v2-setup-flag-n1")).toHaveTextContent("Weak point");
});

it("titles the quiz by what is in it", () => {
  expect(setupTitle([CONCEPTS[0]])).toBe("Meiosis quiz");
  expect(setupTitle(CONCEPTS)).toBe("Meiosis + Osmosis");
  expect(setupTitle([...CONCEPTS, { ...CONCEPTS[0], concept_id: "n3" }])).toBe("Meiosis + 2 more");
  expect(setupTitle([])).toBe("New quiz");
});

it("suggests by need, and never suggests what is already in", () => {
  expect(suggestionsFor(CONCEPTS, ["n1"]).map((t) => t.concept_id)).toEqual(["n2"]);
  expect(suggestionsFor(CONCEPTS, ["n1", "n2"])).toEqual([]);
});

it("splits the questions across the concepts", () => {
  setup({ concepts: ["n1", "n2"] });
  const split = screen.getByTestId("quiz-v2-setup-split");
  expect(split).toHaveTextContent("Meiosis 6");
  expect(split).toHaveTextContent("Osmosis 6");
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

// ── the switches and the way out ────────────────────────────────────────────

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

it("offers the full list when there is one to browse", () => {
  const onBrowse = vi.fn();
  setup({}, { onBrowse });
  fireEvent.click(screen.getByTestId("quiz-v2-setup-browse"));
  expect(onBrowse).toHaveBeenCalled();
});
