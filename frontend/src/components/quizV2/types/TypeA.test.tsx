// @vitest-environment jsdom
/**
 * Recall types (Phase 3 step 5; spec §4.1–§4.4).
 *
 * Most of these are about the `answered` predicate, because §9.2 hangs the
 * Check button on it and both ways of getting it wrong hurt a student: too
 * eager and they submit a half-filled answer believing it complete, too
 * strict and Check never lights and they cannot continue at all.
 *
 * The other half is the rule that the key is never on screen before Check.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import {
  FillQuestion,
  McQuestion,
  ShortQuestion,
  TfQuestion,
  blankIds,
  fillAnswered,
  mcAnswered,
  shortAnswered,
  tfAnswered,
  wordCount,
} from "./TypeA";
import { isAnswered, rendererFor } from "./index";

afterEach(() => cleanup());

const MC = { options: ["Alpha", "Beta", "Gamma"] };
const MULTI = { options: ["Alpha", "Beta", "Gamma"], multi: true };
const FILL = {
  segments: ["The ", { blank: "b1" }, " divides during ", { blank: "b2" }, "."],
};

// ── mc: the zero-index trap ─────────────────────────────────────────────────

it("counts option A as an answer", () => {
  // `0` is falsy. A truthiness test here tells a student who picked the
  // first option that they have not answered — and it passes every test
  // written with option B.
  expect(mcAnswered({ selected: [0] }, MC)).toBe(true);
});

it("does not count an untouched question as answered", () => {
  expect(mcAnswered(null, MC)).toBe(false);
  expect(mcAnswered({}, MC)).toBe(false);
});

it("does not count a negative or fractional index", () => {
  expect(mcAnswered({ selected: [-1] }, MC)).toBe(false);
  expect(mcAnswered({ selected: [1.5] }, MC)).toBe(false);
});

it("counts one tick on a multi-select", () => {
  expect(mcAnswered({ selected: [0] }, MULTI)).toBe(true);
  expect(mcAnswered({ selected: [] }, MULTI)).toBe(false);
});

// ── mc: choosing ────────────────────────────────────────────────────────────

it("replaces the choice on a single-select", () => {
  const onDraft = vi.fn();
  render(<McQuestion payload={MC} draft={{ selected: [0] }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-option-2"));
  expect(onDraft).toHaveBeenCalledWith({ selected: [2] });
});

it("toggles on a multi-select and keeps them in order", () => {
  const onDraft = vi.fn();
  render(<McQuestion payload={MULTI} draft={{ selected: [2] }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-option-0"));
  expect(onDraft).toHaveBeenCalledWith({ selected: [0, 2] });
});

it("unticks a multi-select option that was ticked", () => {
  const onDraft = vi.fn();
  render(<McQuestion payload={MULTI} draft={{ selected: [0, 2] }} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-option-0"));
  expect(onDraft).toHaveBeenCalledWith({ selected: [2] });
});

it("leaves the number keys to the wager", () => {
  // 1 / 2 / 3 are the wager (the key card; Quiz Simulation.dc.html:1001)
  // and are heard on the window. When the options took them too, one
  // keystroke chose an option and set a wager.
  const onDraft = vi.fn();
  render(<McQuestion payload={MC} draft={null} onDraft={onDraft} />);
  fireEvent.keyDown(screen.getByTestId("quiz-v2-mc"), { key: "2" });
  expect(onDraft).not.toHaveBeenCalled();
});

it("moves the selection with the arrow keys on a single-select", () => {
  const onDraft = vi.fn();
  render(<McQuestion payload={MC} draft={null} onDraft={onDraft} />);
  fireEvent.keyDown(screen.getByTestId("quiz-v2-mc"), { key: "ArrowDown" });
  expect(onDraft).toHaveBeenCalledWith({ selected: [1] });
});

it("moves focus but not the ticks when arrowing a multi-select", () => {
  // Arrowing through a multi-select that ticked as it went would be
  // unusable: you could not pass over an option without choosing it.
  const onDraft = vi.fn();
  render(<McQuestion payload={MULTI} draft={null} onDraft={onDraft} />);
  fireEvent.keyDown(screen.getByTestId("quiz-v2-mc"), { key: "ArrowDown" });
  expect(onDraft).not.toHaveBeenCalled();
});

it("is a radiogroup when single and a group when multi", () => {
  const { unmount } = render(<McQuestion payload={MC} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByRole("radiogroup")).toBeInTheDocument();
  unmount();
  render(<McQuestion payload={MULTI} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByRole("group")).toBeInTheDocument();
});

it("keeps exactly one tab stop", () => {
  render(<McQuestion payload={MC} draft={null} onDraft={vi.fn()} />);
  const stops = [0, 1, 2]
    .map((i) => screen.getByTestId(`quiz-v2-option-${i}`))
    .filter((el) => el.getAttribute("tabindex") === "0");
  expect(stops).toHaveLength(1);
});

// ── mc: the key is not on screen before Check ───────────────────────────────

it("shows nothing about the right answer before the answer is marked", () => {
  const { container } = render(
    <McQuestion payload={MC} draft={{ selected: [0] }} onDraft={vi.fn()} />,
  );
  expect(container.querySelectorAll('[data-state="correct"]')).toHaveLength(0);
});

it("marks the right option only once locked", () => {
  render(
    <McQuestion
      payload={MC}
      draft={{ selected: [0] }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "wrong", key: { correct: 2 } }}
    />,
  );
  // The student's wrong pick and the right answer are both marked — §9.2
  // shows the key WITH the feedback, which is where a student learns.
  // Asserted through the accessible name rather than a class: the mark is
  // a shape AND a spoken suffix, and the suffix is the half that has to be
  // right for a student who cannot separate the green from the red.
  expect(screen.getByTestId("quiz-v2-option-2")).toHaveAccessibleName(/correct answer$/);
  expect(screen.getByTestId("quiz-v2-option-0")).toHaveAccessibleName(/your answer, incorrect$/);
  // `aria-disabled`, not `disabled`: a disabled button is not focusable, and
  // a student reviewing their marked answer with the keyboard still needs to
  // reach the row they chose.
  expect(screen.getByTestId("quiz-v2-option-0")).toHaveAttribute("aria-disabled", "true");
});

it("takes no more answers once locked", () => {
  const onDraft = vi.fn();
  render(<McQuestion payload={MC} draft={{ selected: [0] }} onDraft={onDraft} locked />);
  fireEvent.click(screen.getByTestId("quiz-v2-option-1"));
  expect(onDraft).not.toHaveBeenCalled();
});

// ── tf (§4.2) ───────────────────────────────────────────────────────────────

it("counts false as an answer", () => {
  // The same falsiness trap as option A, in a different costume.
  expect(tfAnswered({ value: false })).toBe(true);
  expect(tfAnswered({ value: true })).toBe(true);
  expect(tfAnswered(null)).toBe(false);
});

it("shows the statement", () => {
  render(
    <TfQuestion
      payload={{ statement: "Each cell has 3.2 pg of DNA after meiosis II" }}
      draft={null}
      onDraft={vi.fn()}
    />,
  );
  expect(screen.getByTestId("quiz-v2-tf")).toHaveTextContent("3.2 pg");
});

it("sends true for True and false for False", () => {
  const onDraft = vi.fn();
  render(<TfQuestion payload={{ statement: "x" }} draft={null} onDraft={onDraft} />);
  fireEvent.click(screen.getByTestId("quiz-v2-tf-1"));
  expect(onDraft).toHaveBeenCalledWith({ value: false });
});

// ── fill (§4.3) ─────────────────────────────────────────────────────────────

it("finds every blank in the segments", () => {
  expect(blankIds(FILL)).toEqual(["b1", "b2"]);
});

it("needs every blank filled, not just one", () => {
  // §4.3 marks blanks separately, so submitting with one empty loses that
  // mark for nothing. Check staying dark is the prompt to finish it.
  expect(fillAnswered({ blanks: { b1: "cell" } }, FILL)).toBe(false);
  expect(fillAnswered({ blanks: { b1: "cell", b2: "mitosis" } }, FILL)).toBe(true);
});

it("does not count whitespace as filling a blank", () => {
  expect(fillAnswered({ blanks: { b1: "cell", b2: "   " } }, FILL)).toBe(false);
});

it("is unanswerable when the payload has no blanks", () => {
  expect(fillAnswered({ blanks: {} }, { segments: ["just a sentence"] })).toBe(false);
});

it("renders the sentence around the gaps", () => {
  render(<FillQuestion payload={FILL} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-fill")).toHaveTextContent("divides during");
  expect(screen.getByTestId("quiz-v2-blank-b1")).toBeInTheDocument();
});

it("names each blank for a screen reader", () => {
  // On blank 3 of 4 a screen reader should say which one it is; one label
  // for the whole sentence would not.
  render(<FillQuestion payload={FILL} draft={null} onDraft={vi.fn()} />);
  expect(screen.getByLabelText("Blank 2")).toBeInTheDocument();
});

it("keeps the other blanks when one is typed into", () => {
  const onDraft = vi.fn();
  render(
    <FillQuestion payload={FILL} draft={{ blanks: { b1: "cell" } }} onDraft={onDraft} />,
  );
  fireEvent.change(screen.getByTestId("quiz-v2-blank-b2"), { target: { value: "mitosis" } });
  expect(onDraft).toHaveBeenCalledWith({ blanks: { b1: "cell", b2: "mitosis" } });
});

// ── short (§4.4) ────────────────────────────────────────────────────────────

it("counts words the way a student would", () => {
  expect(wordCount("  two  words ")).toBe(2);
  expect(wordCount("")).toBe(0);
  expect(wordCount("   ")).toBe(0);
});

it("needs something written", () => {
  expect(shortAnswered({ text: "because" })).toBe(true);
  expect(shortAnswered({ text: "  " })).toBe(false);
  expect(shortAnswered(null)).toBe(false);
});

it("shows the word count when there is a limit", () => {
  render(<ShortQuestion payload={{ max_words: 40 }} draft={{ text: "one two" }} onDraft={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-short-words")).toHaveTextContent("2 / 40");
});

it("shows no counter when the type sets no limit", () => {
  render(<ShortQuestion payload={{}} draft={{ text: "one" }} onDraft={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-short-words")).toBeNull();
});

it("does not stop a student who goes over the suggested length", () => {
  // §4.4 grades the answer, not its length. A hard stop would cut a
  // sentence off mid-thought, and the limit is a nudge.
  const onDraft = vi.fn();
  render(
    <ShortQuestion payload={{ max_words: 2 }} draft={{ text: "one two three" }} onDraft={onDraft} />,
  );
  expect(screen.getByTestId("quiz-v2-short-input")).not.toBeDisabled();
  expect(screen.getByTestId("quiz-v2-short-words")).toHaveTextContent("still be marked");
});

// ── the registry ────────────────────────────────────────────────────────────

it("renders a type it does not know as a written answer", () => {
  // A student mid-quiz meeting a type we have not built should get a
  // question they can answer in words, not a blank screen.
  expect(rendererFor("not_a_type").type).toBe("short");
});

it("answers false rather than throwing on a malformed payload", () => {
  expect(isAnswered("fill", { blanks: "nonsense" }, { segments: "nonsense" })).toBe(false);
  expect(isAnswered("mc", null, {})).toBe(false);
});

it("routes each built type to its own renderer", () => {
  for (const type of ["mc", "tf", "fill", "short"]) {
    expect(rendererFor(type).type).toBe(type);
  }
});

// ── the look of the states (slice 4) ────────────────────────────────────────

const WRONG = { outcome: "wrong" } as const;

it("locks every blank while the answer is being checked, and marks none", () => {
  render(
    <FillQuestion
      payload={FILL}
      draft={{ blanks: { b1: "x", b2: "y" } }}
      onDraft={vi.fn()}
      locked
    />,
  );
  for (const id of ["b1", "b2"]) {
    const blank = screen.getByTestId(`quiz-v2-blank-${id}`);
    // Read-only, not disabled: a locked answer keeps its ink and stays
    // reachable, as the option rows do.
    expect(blank).toHaveAttribute("readonly");
    expect(blank).not.toBeDisabled();
    expect(blank).toHaveAttribute("data-mark", "none");
  }
});

it("draws a blank at the height of every other inline field, not at its sentence's line height", () => {
  render(<FillQuestion payload={FILL} draft={null} onDraft={vi.fn()} />);
  // Left to inherit the sentence's tall line, a blank stood 56px.
  const blank = screen.getByTestId("quiz-v2-blank-b1");
  expect(blank.className).toContain("h-9");
  expect(blank.className).toContain("leading-normal");
});

it("shows nothing about the key on a try-again fill", () => {
  // A retryable miss hands the type no result at all.
  render(
    <FillQuestion payload={FILL} draft={{ blanks: { b1: "x", b2: "y" } }} onDraft={vi.fn()} locked />,
  );
  expect(screen.queryByText(/Answer/)).toBeNull();
});

it("marks each blank on the final Check and names the answer of a wrong one", () => {
  render(
    <FillQuestion
      payload={FILL}
      draft={{ blanks: { b1: "cell", b2: "anaphase" } }}
      onDraft={vi.fn()}
      locked
      result={{
        outcome: "wrong",
        parts: { b1: true, b2: false },
        key: { blanks: { b1: { accepted: ["cell"] }, b2: { accepted: ["prophase"] } } },
      }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-blank-b1")).toHaveAttribute("data-mark", "right");
  expect(screen.getByTestId("quiz-v2-blank-b2")).toHaveAttribute("data-mark", "wrong");
  expect(screen.getByTestId("quiz-v2-blank-b2-answer")).toHaveTextContent("prophase");
  expect(screen.queryByTestId("quiz-v2-blank-b1-answer")).toBeNull();
});

it("marks a one-blank fill from the whole outcome when there are no part marks", () => {
  render(
    <FillQuestion
      payload={{ segments: ["Crossing over in ", { blank: "a" }, " I."] }}
      draft={{ blanks: { a: "prophase" } }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "correct" }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-blank-a")).toHaveAttribute("data-mark", "right");
});

it("holds a written answer to 2,000 characters", () => {
  const onDraft = vi.fn();
  render(<ShortQuestion payload={{}} draft={null} onDraft={onDraft} />);
  const box = screen.getByTestId("quiz-v2-short-input");
  expect(box).toHaveAttribute("maxlength", "2000");
  fireEvent.change(box, { target: { value: "a".repeat(2500) } });
  expect(onDraft).toHaveBeenCalledWith({ text: "a".repeat(2000) });
});

it("counts characters only near the cap, and says when it is reached", () => {
  const { rerender } = render(
    <ShortQuestion payload={{ max_words: 40 }} draft={{ text: "word" }} onDraft={vi.fn()} />,
  );
  expect(screen.queryByTestId("quiz-v2-short-chars")).toBeNull();
  rerender(
    <ShortQuestion payload={{ max_words: 40 }} draft={{ text: "a".repeat(1900) }} onDraft={vi.fn()} />,
  );
  expect(screen.getByTestId("quiz-v2-short-chars")).toHaveTextContent("1,900 / 2,000");
  rerender(
    <ShortQuestion payload={{ max_words: 40 }} draft={{ text: "a".repeat(2000) }} onDraft={vi.fn()} />,
  );
  expect(screen.getByTestId("quiz-v2-short-chars")).toHaveAttribute("data-at-cap", "true");
});

it("locks the short box and leaves it unmarked until the final Check", () => {
  render(<ShortQuestion payload={{}} draft={{ text: "They are not different." }} onDraft={vi.fn()} locked />);
  const box = screen.getByTestId("quiz-v2-short-input");
  expect(box).toHaveAttribute("readonly");
  expect(box).toHaveAttribute("data-mark", "none");
  expect(screen.queryByTestId("quiz-v2-short-model")).toBeNull();
});

it("marks a wrong short answer and shows the model answer under it", () => {
  render(
    <ShortQuestion
      payload={{}}
      draft={{ text: "They are not different." }}
      onDraft={vi.fn()}
      locked
      result={{ ...WRONG, key: { model_answer: "Sister chromatids are identical copies." } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-short-input")).toHaveAttribute("data-mark", "wrong");
  expect(screen.getByTestId("quiz-v2-short-model")).toHaveTextContent(
    "Model answerSister chromatids are identical copies.",
  );
});

it("marks a right short answer green and shows no model answer", () => {
  render(
    <ShortQuestion
      payload={{}}
      draft={{ text: "identical copies" }}
      onDraft={vi.fn()}
      locked
      result={{ outcome: "correct", key: { model_answer: "Identical copies." } }}
    />,
  );
  expect(screen.getByTestId("quiz-v2-short-input")).toHaveAttribute("data-mark", "right");
  expect(screen.queryByTestId("quiz-v2-short-model")).toBeNull();
});

it("locks the true/false options and shows no key without a result", () => {
  render(<TfQuestion payload={{ statement: "S" }} draft={{ value: false }} onDraft={vi.fn()} locked />);
  expect(screen.getByTestId("quiz-v2-tf-1")).toHaveAttribute("aria-checked", "true");
  expect(screen.getByTestId("quiz-v2-tf-0")).toHaveAttribute("aria-disabled", "true");
  expect(screen.queryByRole("img")).toBeNull();
});
