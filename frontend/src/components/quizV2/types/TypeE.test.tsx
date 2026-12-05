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
  render(<CalcQuestion payload={CALC} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-calc-show-work")).toHaveTextContent("optional");
  expect(calcAnswered({ value: "9.8", unit: "m/s" }, CALC)).toBe(true);
});

it("says working is kept and not marked", () => {
  render(<CalcQuestion payload={CALC} draft={null} onDraft={vi.fn()} />);
  fireEvent.click(screen.getByTestId("quiz-v2-calc-show-work"));
  expect(screen.getByText(/not marked/)).toBeInTheDocument();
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
  expect(screen.getByTestId("quiz-v2-manip-result")).toHaveTextContent("?");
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
      result={{ outcome: "wrong", key: { correct: 1 } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-predict-reveal")).toHaveTextContent("It falls");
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

it("stops offering a piece once it is placed", () => {
  render(<BuildQuestion payload={BUILD} draft={{ sequence: [0] }} onDraft={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-block-0")).toBeNull();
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
