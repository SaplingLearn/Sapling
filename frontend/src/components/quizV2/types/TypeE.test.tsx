// @vitest-environment jsdom
/**
 * Calculate-and-apply types (Phase 3 step 9; spec §4.22–§4.26).
 *
 * Two rules these are really about.
 *
 * **Nothing is computed in the browser.** The answer goes to the server as
 * the student typed it and §5.2 parses it there. A front end that helpfully
 * normalised a comma or rounded to two places would be grading, quietly, in
 * a second place that could disagree with the first.
 *
 * **Nothing is revealed early.** `manip` hides its result and `predict`
 * hides its reveal until the answer is in — that IS those two types. A
 * student who can see the outcome first is reading it off, not working it
 * out.
 *
 * This file also pins that all twenty-six types have a renderer.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import {
  BuildQuestion,
  CalcQuestion,
  ManipQuestion,
  PredictQuestion,
  StepsQuestion,
  buildAnswered,
  calcAnswered,
  manipAnswered,
  predictAnswered,
  stepsAnswered,
} from "./TypeE";
import { RENDERERS, TYPE_COUNT, rendererFor } from "./index";

afterEach(() => cleanup());

// ── calc (§4.22) ────────────────────────────────────────────────────────────

const CALC = { units: ["m/s", "m/s²"], allow_work: true };

it("sends the number as a string, untouched", () => {
  // A `number` input silently drops what it cannot parse, so "3.0e8" or a
  // stray comma would vanish as the student typed it and they would never
  // know why. §5.2 parses it on the server, where the rules are written.
  const onDraft = vi.fn();
  render(<CalcQuestion payload={CALC} draft={null} onDraft={onDraft} />);
  const input = screen.getByTestId("quiz-v2-calc-value");
  expect(input).toHaveAttribute("type", "text");
  fireEvent.change(input, { target: { value: "3,5e8" } });
  expect(onDraft).toHaveBeenCalledWith({ value: "3,5e8" });
});

it("needs a unit when the question offers units", () => {
  // §4.22 scores the right number with the wrong unit at half, so the unit
  // is part of the answer.
  expect(calcAnswered({ value: "9.8" }, CALC)).toBe(false);
  expect(calcAnswered({ value: "9.8", unit: "m/s²" }, CALC)).toBe(true);
});

it("needs only a number when it offers none", () => {
  expect(calcAnswered({ value: "9.8" }, {})).toBe(true);
});

it("offers working without demanding it", () => {
  // The box is there from the start, under the answer: opening it from a
  // link pushed the rest of the card down mid-answer.
  render(<CalcQuestion payload={CALC} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByLabelText(/optional/)).toBe(screen.getByTestId("quiz-v2-calc-work"));
  expect(screen.queryByTestId("quiz-v2-calc-show-work")).toBeNull();
  expect(calcAnswered({ value: "9.8", unit: "m/s" }, CALC)).toBe(true);
});

it("says working is not marked", () => {
  render(<CalcQuestion payload={CALC} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByText(/not marked/)).toBeInTheDocument();
});

it("has no working box when the question does not ask for one", () => {
  render(<CalcQuestion payload={{ units: ["m/s"] }} draft={null} onDraft={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-calc-work")).toBeNull();
});

it("draws the number and the unit beside it at one height", () => {
  render(<CalcQuestion payload={CALC} draft={null} onDraft={vi.fn()} />);
  // The number is the inline field (36px); the select's button is told the
  // same from its wrapper, where it stood 2px taller.
  expect(screen.getByTestId("quiz-v2-calc-value").className).toContain("h-9");
  expect(screen.getByTestId("quiz-v2-calc-unit").parentElement?.className).toContain("[&>button]:h-9");
});

it("chooses the unit from the house select", () => {
  const onDraft = vi.fn();
  render(<CalcQuestion payload={CALC} draft={{ value: "9.8" }} onDraft={onDraft} />);
  const unit = screen.getByTestId("quiz-v2-calc-unit");
  expect(unit.tagName).toBe("BUTTON");
  expect(unit).toHaveTextContent("Unit…");
  fireEvent.click(unit);
  fireEvent.click(screen.getByTestId("quiz-v2-calc-unit-option-m/s²"));
  expect(onDraft).toHaveBeenCalledWith({ value: "9.8", unit: "m/s²" });
});

it("shows the working back once the answer is in", () => {
  // §4.22: stored and shown back. A student reviewing a wrong answer wants
  // to see where their arithmetic went.
  render(
    <CalcQuestion
      payload={CALC}
      draft={{ value: "9.8", unit: "m/s", work: ["v = u + at", "= 9.8"] }}
      onDraft={vi.fn()}
      locked
    />,
  );
  expect(screen.getByTestId("quiz-v2-calc-work-shown")).toHaveTextContent("v = u + at");
});

// ── steps (§4.23) ───────────────────────────────────────────────────────────

const STEPS = {
  steps: [
    { label: "Find the force", placeholder: "N" },
    { label: "Find the acceleration", placeholder: "m/s²" },
  ],
};

it("asks each step separately and names it", () => {
  render(<StepsQuestion payload={STEPS} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByLabelText("Find the force")).toBeInTheDocument();
  expect(screen.getByLabelText("Find the acceleration")).toBeInTheDocument();
});

it("needs every step", () => {
  // §4.23 marks each separately and a later step can still earn its mark
  // after an earlier one goes wrong, so a blank is a mark thrown away.
  // `steps` travels as the server's ordered list, not a record keyed "0":
  // the record parsed as nothing, so the type could not be answered.
  expect(stepsAnswered({ steps: ["12"] }, STEPS)).toBe(false);
  expect(stepsAnswered({ steps: ["12", "3"] }, STEPS)).toBe(true);
});

it("keeps the other steps when one is typed into", () => {
  const onDraft = vi.fn();
  render(<StepsQuestion payload={STEPS} draft={{ steps: ["12"] }} onDraft={onDraft} />);
  fireEvent.change(screen.getByTestId("quiz-v2-step-1"), { target: { value: "3" } });
  expect(onDraft).toHaveBeenCalledWith({ steps: ["12", "3"] });
});

// ── manip (§4.24) ───────────────────────────────────────────────────────────

const MANIP = { control: { kind: "slider", stops: ["Low", "Medium", "High"] }, render: "cells" };

it("hides the result until the answer is in", () => {
  // §4.24. A student who can see the outcome before answering is reading it
  // off, not working it out.
  render(<ManipQuestion payload={MANIP} draft={{ stop: 1 }} onDraft={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-manip-result")).toBeNull();
});

it("names the control and says what it is set to", () => {
  render(
    <ManipQuestion
      payload={{ control: { kind: "slider", label: "Temperature", stops: ["Low", "Medium", "High"] } }}
      draft={{ stop: 1 }}
      onDraft={vi.fn()}
    />,
  );
  expect(screen.getByLabelText("Temperature")).toBe(screen.getByTestId("quiz-v2-manip-slider"));
  expect(screen.getByTestId("quiz-v2-manip-stop")).toHaveTextContent("Medium");
});

it("shows the result once it is", () => {
  render(
    <ManipQuestion
      payload={MANIP}
      draft={{ stop: 1 }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "correct", key: { outcome: "The cells divide faster." } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-manip-result")).toHaveTextContent("divide faster");
});

it("is unanswered until the slider is moved", () => {
  // The slider LOOKS like it is at stop 0 from the start; the answer is not
  // set until the student moves it.
  expect(manipAnswered(null)).toBe(false);
  expect(manipAnswered({ stop: 0 })).toBe(true);
});

it("says to move the slider before it has been moved", () => {
  render(<ManipQuestion payload={MANIP} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-manip-stop")).toHaveTextContent("Move the slider");
});

it("names the current stop for a screen reader", () => {
  render(<ManipQuestion payload={MANIP} draft={{ stop: 2 }} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-manip-slider")).toHaveAttribute("aria-valuetext", "High");
});

// ── predict (§4.25) ─────────────────────────────────────────────────────────

const PREDICT = { options: ["It rises", "It falls", "No change"] };

it("reveals nothing before the answer is in", () => {
  // Committing first is the whole type.
  render(<PredictQuestion payload={PREDICT} draft={{ selected: 0 }} onDraft={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-predict-reveal")).toBeNull();
});

it("reveals after", () => {
  render(
    <PredictQuestion
      payload={PREDICT}
      draft={{ selected: 0 }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "wrong", key: { correct: 1, reveal_text: "It falls, because air drags on it." } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-predict-reveal")).toHaveTextContent("It falls, because air drags on it.");
  // The right prediction is marked on its own row, like any other choice.
  expect(screen.getByTestId("quiz-v2-predict-options-option-1")).toHaveAccessibleName(/It falls.*correct/i);
});

it("needs a prediction", () => {
  expect(predictAnswered(null)).toBe(false);
  expect(predictAnswered({ selected: 0 })).toBe(true);
});

// ── build (§4.26) ───────────────────────────────────────────────────────────

const BUILD = { blocks: ["Transcribe", "Eat lunch", "Translate", "Fold"] };

it("adds pieces in the order they are chosen", () => {
  const onDraft = vi.fn();
  render(<BuildQuestion payload={BUILD} draft={{ sequence: [0] }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-block-2"));
  expect(onDraft).toHaveBeenCalledWith({ sequence: [0, 2] });
});

it("takes a piece back out", () => {
  const onDraft = vi.fn();
  render(<BuildQuestion payload={BUILD} draft={{ sequence: [0, 2] }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-build-placed-0"));
  expect(onDraft).toHaveBeenCalledWith({ sequence: [2] });
});

it("stops offering a piece once it is placed, and keeps its place in the bank", () => {
  const onDraft = vi.fn();
  render(<BuildQuestion payload={BUILD} draft={{ sequence: [0] }} onDraft={onDraft} />);
  expect(screen.getByTestId("quiz-v2-block-0")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-block-0")).toHaveAttribute("data-used", "true");
  expect(screen.getByTestId("quiz-v2-block-1")).toBeEnabled();
  fireEvent.click(screen.getByTestId("quiz-v2-block-0"));
  expect(onDraft).not.toHaveBeenCalled();
});

it("says that not every piece belongs", () => {
  // §4.26's blocks include decoys, so "use them all" is the wrong
  // instruction — and saying nothing implies it.
  render(<BuildQuestion payload={BUILD} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-build-note")).toHaveTextContent("Not every piece belongs");
});

it("is answered once anything is placed", () => {
  // Decoys mean there is no "all of them" to wait for.
  expect(buildAnswered({ sequence: [] })).toBe(false);
  expect(buildAnswered({ sequence: [0] })).toBe(true);
});

it("numbers the placed pieces for a screen reader", () => {
  render(<BuildQuestion payload={BUILD} draft={{ sequence: [2] }} onDraft={vi.fn()} />);
  expect(screen.getByLabelText(/1: Translate/)).toBeInTheDocument();
});

// ── all twenty-six ──────────────────────────────────────────────────────────

const ALL_TYPES = [
  "mc", "tf", "fill", "short",
  "data", "passage", "design", "scenario", "why", "case",
  "explain", "connect", "compare", "flaw", "dialogue",
  "label", "sequence", "sketch", "sort", "highlight", "position",
  "calc", "steps", "manip", "predict", "build",
];

it("has a renderer for every type the backend serves", () => {
  // Without this, a type lost in a refactor falls back to a text box for
  // every student and nothing fails — they just get a worse quiz.
  expect(ALL_TYPES).toHaveLength(TYPE_COUNT);
  expect(Object.keys(RENDERERS).sort()).toEqual([...ALL_TYPES].sort());
});

it("gives each type its own renderer rather than the fallback", () => {
  for (const type of ALL_TYPES) {
    expect(rendererFor(type).type).toBe(type);
  }
});

it("never throws on a malformed payload, whatever the type", () => {
  // A bad item must be a question the student cannot submit, never a screen
  // that will not render.
  for (const type of ALL_TYPES) {
    expect(() => rendererFor(type).answered(null, {})).not.toThrow();
    expect(() => rendererFor(type).answered({ nonsense: true }, { nonsense: true })).not.toThrow();
  }
});

// ── the three states: checking, try again, final ────────────────────────────
//
// Checking and a first wrong attempt reach a type as `locked` with no
// `result`: every input is locked, the answer stays, and nothing is marked or
// revealed. Only a `result` marks the answer and shows the right one.

it("locks the calc inputs while checking and marks nothing", () => {
  render(<CalcQuestion payload={CALC} draft={{ value: "9.8", unit: "m/s" }} onDraft={vi.fn()} locked />);
  expect(screen.getByTestId("quiz-v2-calc")).toHaveAttribute("data-locked", "true");
  expect(screen.getByTestId("quiz-v2-calc-value")).toHaveAttribute("readonly");
  expect(screen.getByTestId("quiz-v2-calc-unit")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-calc-value")).not.toHaveAttribute("data-state");
  expect(screen.queryByTestId("quiz-v2-calc-answer")).toBeNull();
});

it("marks a right number with the wrong unit as partly right, and shows the answer", () => {
  render(
    <CalcQuestion
      payload={CALC}
      draft={{ value: "9.8", unit: "m/s" }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "partial", key: { value: 9.8, unit: "m/s²" } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-calc-value")).toHaveAttribute("data-state", "right");
  expect(screen.getByTestId("quiz-v2-calc-unit-box")).toHaveAttribute("data-state", "wrong");
  expect(screen.getByTestId("quiz-v2-calc-answer")).toHaveTextContent("Correct answer9.8 m/s²");
  // A mark for each, in words as well as colour.
  expect(screen.getAllByRole("img", { name: "Correct" })).toHaveLength(1);
  expect(screen.getAllByRole("img", { name: "Incorrect" })).toHaveLength(1);
});

it("shows the key's working with the answer", () => {
  render(
    <CalcQuestion
      payload={CALC}
      draft={{ value: "3", unit: "m/s" }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "wrong", key: { value: 9.8, unit: "m/s²", worked: ["v = u + at", "= 9.8 m/s²"] } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-calc-answer")).toHaveTextContent("v = u + at");
});

it("marks both calc parts right and states no answer when it is right", () => {
  render(
    <CalcQuestion
      payload={CALC}
      draft={{ value: "9.8", unit: "m/s²" }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "correct", key: { value: 9.8, unit: "m/s²" } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-calc-value")).toHaveAttribute("data-state", "right");
  expect(screen.getByTestId("quiz-v2-calc-unit-box")).toHaveAttribute("data-state", "right");
  expect(screen.queryByTestId("quiz-v2-calc-answer")).toBeNull();
});

it("caps the working at 2,000 characters and says so near the cap", () => {
  const onDraft = vi.fn();
  const work = ["x".repeat(1900)];
  render(<CalcQuestion payload={CALC} draft={{ value: "1", unit: "m/s", work }} onDraft={onDraft} />);
  expect(screen.getByTestId("quiz-v2-calc-work")).toHaveAttribute("maxlength", "2000");
  expect(screen.getByTestId("quiz-v2-calc-work-chars")).toHaveTextContent("1,900 / 2,000 characters");
  fireEvent.change(screen.getByTestId("quiz-v2-calc-work"), { target: { value: "y".repeat(2500) } });
  expect(onDraft).toHaveBeenCalledWith(expect.objectContaining({ work: ["y".repeat(2000)] }));
});

it("says the working is at its cap when it is", () => {
  render(<CalcQuestion payload={CALC} draft={{ value: "1", unit: "m/s", work: ["x".repeat(2000)] }} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-calc-work-chars")).toHaveAttribute("data-at-cap", "true");
});

it("does not show a counter far from the cap", () => {
  render(<CalcQuestion payload={CALC} draft={{ value: "1", unit: "m/s", work: ["short"] }} onDraft={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-calc-work-chars")).toBeNull();
});

it("locks the steps while checking and marks nothing", () => {
  render(<StepsQuestion payload={STEPS} draft={{ steps: ["12", "3"] }} onDraft={vi.fn()} locked />);
  expect(screen.getByTestId("quiz-v2-step-0")).toHaveAttribute("readonly");
  expect(screen.getByTestId("quiz-v2-step-0")).toHaveValue("12");
  expect(screen.queryByTestId("quiz-v2-step-note-0")).toBeNull();
  expect(screen.queryByRole("img", { name: "Incorrect" })).toBeNull();
});

it("marks each step by the grader's part for its label and shows the key's working for a wrong one", () => {
  render(
    <StepsQuestion
      payload={STEPS}
      draft={{ steps: ["12", "9"] }}
      onDraft={vi.fn()}
      locked
      result={{
        outcome: "partial",
        parts: { "Find the force": true, "Find the acceleration": false },
        key: { steps: [{ value: "12" }, { value: "3", show: "3 m/s²", why: "Divide the force by the mass." }] },
      }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-step-0").closest("li")).toHaveAttribute("data-state", "right");
  expect(screen.getByTestId("quiz-v2-step-1").closest("li")).toHaveAttribute("data-state", "wrong");
  expect(screen.getByTestId("quiz-v2-step-note-1")).toHaveTextContent("Step 2: 3 m/s². Divide the force by the mass.");
  expect(screen.getByTestId("quiz-v2-steps-answer")).toHaveTextContent("Correct answer");
  expect(screen.queryByTestId("quiz-v2-step-note-0")).toBeNull();
});

it("keeps the manip slider locked while checking and the result hidden", () => {
  render(<ManipQuestion payload={MANIP} draft={{ stop: 1 }} onDraft={vi.fn()} locked />);
  expect(screen.getByTestId("quiz-v2-manip-slider")).toBeDisabled();
  expect(screen.queryByTestId("quiz-v2-manip-result")).toBeNull();
  expect(screen.getByTestId("quiz-v2-manip")).not.toHaveAttribute("data-final");
});

it("marks the chosen stop and the key's stop once final", () => {
  render(
    <ManipQuestion
      payload={MANIP}
      draft={{ stop: 0 }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "wrong", key: { stop: 2, outcome: "The cells divide faster." } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-manip")).toHaveAttribute("data-final", "true");
  const ticks = screen.getByTestId("quiz-v2-manip").querySelectorAll("[data-state]");
  expect([...ticks].map((t) => `${t.firstChild?.textContent}:${t.getAttribute("data-state")}`)).toEqual(["Low:wrong", "High:right"]);
  // The student's setting is marked beside its name, in words.
  expect(screen.getAllByRole("img", { name: "Incorrect" })).toHaveLength(1);
  // The right setting is named once, with what it does.
  expect(screen.getByTestId("quiz-v2-manip-result")).toHaveTextContent("Correct settingHigh. The cells divide faster.");
});

it("moves the manip slider from the keyboard's native control", () => {
  const onDraft = vi.fn();
  render(<ManipQuestion payload={MANIP} draft={null} onDraft={onDraft} />);
  fireEvent.change(screen.getByTestId("quiz-v2-manip-slider"), { target: { value: "2" } });
  expect(onDraft).toHaveBeenCalledWith({ stop: 2 });
});

it("draws the prediction options as the house answer rows", () => {
  render(<PredictQuestion payload={{ options: ["1 chromosomes", "2 chromosomes", "No change"] }} draft={null} onDraft={vi.fn()} />);
  const first = screen.getByTestId("quiz-v2-predict-options-option-0");
  expect(first).toHaveClass("answer-option");
  expect(first).toHaveAccessibleName("A. 1 chromosomes");
  expect(screen.getByTestId("quiz-v2-predict-options-option-2")).toHaveTextContent("No change");
  // The prompt is the card's heading; nothing here asks it again.
  expect(screen.queryByText(/What do you think happens/)).toBeNull();
});

it("picks a prediction by arrow key", () => {
  const onDraft = vi.fn();
  render(<PredictQuestion payload={PREDICT} draft={{ selected: 0 }} onDraft={onDraft} />);
  fireEvent.keyDown(screen.getByTestId("quiz-v2-predict-options"), { key: "ArrowRight" });
  expect(onDraft).toHaveBeenCalledWith({ selected: 1 });
});

it("locks the prediction while checking and shows neither mark nor reveal", () => {
  const onDraft = vi.fn();
  render(<PredictQuestion payload={PREDICT} draft={{ selected: 0 }} onDraft={onDraft} locked />);
  fireEvent.click(screen.getByTestId("quiz-v2-predict-options-option-1"));
  fireEvent.keyDown(screen.getByTestId("quiz-v2-predict-options"), { key: "ArrowRight" });
  expect(onDraft).not.toHaveBeenCalled();
  expect(screen.getByTestId("quiz-v2-predict-options-option-0")).toHaveAttribute("aria-checked", "true");
  expect(screen.getByTestId("quiz-v2-predict-options-option-0")).toHaveAttribute("aria-disabled", "true");
  expect(screen.queryByTestId("quiz-v2-predict-reveal")).toBeNull();
  expect(screen.queryByRole("img", { name: "Correct" })).toBeNull();
});

it("marks the wrong prediction and the right one, and reveals what happens", () => {
  render(
    <PredictQuestion
      payload={PREDICT}
      draft={{ selected: 0 }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "wrong", key: { correct: 1, reveal_text: "It falls because of friction." } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-predict-options-option-0")).toHaveClass("answer-option--chosen-wrong");
  expect(screen.getByTestId("quiz-v2-predict-options-option-1")).toHaveClass("answer-option--correct");
  expect(screen.getByTestId("quiz-v2-predict-reveal")).toHaveTextContent("What happensIt falls because of friction.");
});

it("locks the build pieces while checking and shows no ghost of the answer", () => {
  const onDraft = vi.fn();
  render(<BuildQuestion payload={BUILD} draft={{ sequence: [2, 0] }} onDraft={onDraft} locked />);
  fireEvent.click(screen.getByTestId("quiz-v2-block-1"));
  fireEvent.click(screen.getByTestId("quiz-v2-build-placed-0"));
  expect(onDraft).not.toHaveBeenCalled();
  expect(screen.getByTestId("quiz-v2-block-1")).toBeDisabled();
  expect(screen.queryByTestId("quiz-v2-build-ghost")).toBeNull();
  expect(screen.getByTestId("quiz-v2-build-area")).not.toHaveAttribute("data-state");
});

it("marks each placed piece and shows the right order as a ghost when wrong", () => {
  render(
    <BuildQuestion
      payload={BUILD}
      draft={{ sequence: [2, 0] }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "wrong", key: { sequence: [0, 2] } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-build-area")).toHaveAttribute("data-state", "wrong");
  expect(screen.getByTestId("quiz-v2-build-placed-0")).toHaveAttribute("data-state", "wrong");
  expect(screen.getByTestId("quiz-v2-build-ghost")).toHaveTextContent("Correct orderTranscribeTranslate");
});

it("draws no ghost when the build is right", () => {
  render(
    <BuildQuestion
      payload={BUILD}
      draft={{ sequence: [0, 2] }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "correct", key: { sequence: [0, 2] } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-build-area")).toHaveAttribute("data-state", "right");
  expect(screen.getByTestId("quiz-v2-build-placed-1")).toHaveAttribute("data-state", "right");
  expect(screen.queryByTestId("quiz-v2-build-ghost")).toBeNull();
});
