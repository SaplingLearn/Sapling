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
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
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

it("draws no reasons the server did not give", () => {
  // The prototype's "Why these types for Midterm 2" is the server's; with
  // nothing handed in there is no card, not an invented one.
  setup({ types: ["explain", "short"] });
  openPicker();
  expect(screen.queryByTestId("quiz-v2-type-picker-why")).toBeNull();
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

// ── the six frames of Quiz Setup.dc.html ────────────────────────────────────

const BIO: QuizV2ConceptTile[] = [
  { concept_id: "meiosis", name: "Meiosis", mastery: 0.28, stale: false, need: 1, misconception: true },
  { concept_id: "mitosis", name: "Mitosis", mastery: 0.36, stale: false, need: 0.8 },
  { concept_id: "cell-cycle-checkpoints", name: "Cell cycle checkpoints", mastery: 0.47, stale: true, need: 0.6 },
  { concept_id: "cytokinesis", name: "Cytokinesis", mastery: 0, stale: false, need: 0.4 },
  { concept_id: "cell-cycle", name: "Cell cycle", mastery: 0.58, stale: false, need: 0.2 },
];

const FULL = {
  ...CONFIG,
  presets: [
    CONFIG.presets[0],
    { key: "exam_style", name: "Exam-style", blurb: "Common exam formats", types: ["mc", "short"] },
    ...CONFIG.presets.slice(1),
  ],
  lengths: [
    { key: "quick", name: "Quick", items: 5 },
    { key: "standard", name: "Standard", items: 12 },
    { key: "deep", name: "Deep", items: 20 },
  ],
} as unknown as QuizV2Config;

function frame(ids: string[], props: Record<string, unknown> = {}, over: Partial<SetupChoice> = {}) {
  const onChange = vi.fn();
  render(
    <QuizV2Setup
      config={FULL}
      concepts={BIO}
      value={{ ...CHOICE, concepts: ids, ...over }}
      onChange={onChange}
      onStart={vi.fn()}
      {...props}
    />,
  );
  return { onChange };
}

it("s-concept: one concept, titled by it, with no way to remove the only card", () => {
  frame(["meiosis"], { backLabel: "Study Hub", onBack: vi.fn() });
  expect(screen.getByTestId("quiz-v2-setup-title")).toHaveTextContent("Meiosis quiz");
  expect(screen.getByTestId("quiz-v2-setup-back")).toHaveTextContent("Study Hub");
  const card = screen.getByTestId("quiz-v2-setup-concept-meiosis");
  expect(card).toHaveTextContent("28%");
  expect(screen.getByTestId("quiz-v2-setup-tier-meiosis")).toHaveTextContent("Struggling");
  expect(screen.getByTestId("quiz-v2-setup-flag-meiosis")).toHaveTextContent("Weak point");
  expect(screen.queryByTestId("quiz-v2-setup-remove-meiosis")).toBeNull();
  expect(screen.getByText("Add to this quiz")).toBeInTheDocument();
  // The split bar of one concept is all twelve.
  expect(screen.getByTestId("quiz-v2-setup-split")).toHaveTextContent("Meiosis 12");
});

it("s-added: related concepts come in one tap each, and a tapped one leaves the offers", () => {
  const { onChange } = frame(["meiosis"], { backLabel: "Study Guide" });
  expect(screen.getByTestId("quiz-v2-setup-add-mitosis")).toBeInTheDocument();
  fireEvent.click(screen.getByTestId("quiz-v2-setup-add-mitosis"));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ concepts: ["meiosis", "mitosis"] }));
  cleanup();
  frame(["meiosis", "mitosis", "cell-cycle-checkpoints"]);
  expect(screen.getByTestId("quiz-v2-setup-title")).toHaveTextContent("Meiosis + 2 more");
  expect(screen.queryByTestId("quiz-v2-setup-add-mitosis")).toBeNull();
  expect(screen.getByTestId("quiz-v2-setup-flag-cell-cycle-checkpoints")).toHaveTextContent(
    "Going stale",
  );
});

it("offers at most three related concepts", () => {
  frame(["meiosis"]);
  expect(screen.getAllByTestId(/^quiz-v2-setup-add-/)).toHaveLength(3);
});

it("s-basket: three concepts at Deep split twenty questions 7, 7 and 6", () => {
  frame(["meiosis", "mitosis", "cell-cycle-checkpoints"], {}, { length: "deep" });
  const split = screen.getByTestId("quiz-v2-setup-split");
  expect(split).toHaveTextContent("Meiosis 7");
  expect(split).toHaveTextContent("Mitosis 7");
  expect(split).toHaveTextContent("Cell cycle checkpoints 6");
  expect(screen.getByTestId("quiz-v2-length-deep")).toHaveAttribute("aria-checked", "true");
});

it("s-launcher: back goes to the Quiz Builder, and Ready to learn is a flag, not a tier", () => {
  const onBack = vi.fn();
  frame(["meiosis", "mitosis", "cytokinesis"], { backLabel: "Quiz Builder", onBack });
  fireEvent.click(screen.getByTestId("quiz-v2-setup-back"));
  expect(onBack).toHaveBeenCalled();
  expect(screen.getByTestId("quiz-v2-setup-tier-cytokinesis")).toHaveTextContent("New");
  expect(screen.getByTestId("quiz-v2-setup-flag-cytokinesis")).toHaveTextContent("Ready to learn");
});

it("s-types: the Change button opens the dialog on the exam preset", () => {
  frame(["meiosis"], {}, { preset: "ai_next_exam", types: ["explain", "short"] });
  expect(screen.getByTestId("quiz-v2-open-types")).toHaveTextContent("Best for next exam");
  fireEvent.click(screen.getByTestId("quiz-v2-open-types"));
  expect(screen.getByRole("dialog", { name: "Question types" })).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-preset-ai_next_exam")).toHaveAttribute("aria-checked", "true");
});

it("s-noexam: with no exam the first preset is Exam-style and the rail never says 'next exam'", () => {
  frame(["meiosis", "mitosis"], { hasExam: false }, { preset: "exam_style", types: ["mc"] });
  // The exam preset's own types are only a custom mix when it is not offered.
  expect(screen.getByTestId("quiz-v2-open-types")).not.toHaveTextContent("Best for next exam");
  fireEvent.click(screen.getByTestId("quiz-v2-open-types"));
  expect(within(screen.getByRole("radiogroup", { name: "Preset" })).getAllByRole("radio")[0]).toHaveTextContent("Exam-style");
  expect(screen.queryByTestId("quiz-v2-preset-ai_next_exam")).toBeNull();
});

it("s-noexam: a set that is the exam preset reads as a custom mix", () => {
  frame(["meiosis"], { hasExam: false }, { types: ["explain", "short"] });
  expect(screen.getByTestId("quiz-v2-open-types")).toHaveTextContent("Custom mix");
});

// ── what must not appear (takeover 5f, 10b) ─────────────────────────────────

it("shows none of the old XP rules, wager stakes or hint costs", () => {
  frame(["meiosis", "mitosis"]);
  openPicker();
  const text = document.body.textContent ?? "";
  for (const banned of [
    "No bonus, no loss",
    "+10 if right",
    "−5 if wrong",
    "+25 / −15",
    "+10 / −5",
    "No wager, no XP lost",
    "XP",
    "running cost",
  ]) {
    expect(text).not.toContain(banned);
  }
});

it("has no Difficulty control: the quiz sets difficulty from mastery", () => {
  frame(["meiosis"]);
  expect(screen.queryByText("Difficulty")).toBeNull();
});
