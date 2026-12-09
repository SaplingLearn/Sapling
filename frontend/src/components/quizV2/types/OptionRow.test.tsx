// @vitest-environment jsdom
/**
 * Quiz v2's answer row (Phase 3b step 24).
 *
 * Six of the twenty-six types are "pick one of these", so this is the
 * surface a student meets most. What is worth testing is the three things
 * it has to guarantee, none of which is a colour: picking must not nudge
 * the text, the verdict must not reflow the row, and nothing is signalled
 * by colour alone.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { twStyle } from "@/test-utils/twStyle";

import { OptionRow } from "./OptionRow";

afterEach(() => cleanup());

const row = (props: Partial<React.ComponentProps<typeof OptionRow>> = {}) =>
  render(<OptionRow letter="A" text="Metaphase" state="default" testid="opt" {...props} />);

it("says the verdict in words, not only in colour", () => {
  // The mark is a shape and a spoken suffix. A student who cannot separate
  // the green from the red reads the suffix.
  const { rerender } = row({ state: "correct" });
  expect(screen.getByTestId("opt")).toHaveAccessibleName("A. Metaphase — correct answer");
  rerender(<OptionRow letter="A" text="Metaphase" state="chosen-wrong" testid="opt" />);
  expect(screen.getByTestId("opt")).toHaveAccessibleName("A. Metaphase — your answer, incorrect");
  rerender(<OptionRow letter="A" text="Metaphase" state="partial" testid="opt" />);
  expect(screen.getByTestId("opt")).toHaveAccessibleName("A. Metaphase — your answer, partly right");
});

it("does not move the text when it is picked or marked", () => {
  // Every state is the same house row (`.answer-option`) plus what the
  // state adds, and what a state adds is a colour and a ring: never a
  // border width or an inset, which would shift the text under the
  // student's eye as they chose.
  const { rerender } = row();
  for (const state of ["default", "selected", "correct", "chosen-wrong", "muted", "partial"] as const) {
    rerender(<OptionRow letter="A" text="Metaphase" state={state} testid="opt" />);
    const el = screen.getByTestId("opt");
    expect(el).toHaveClass("answer-option");
    const added = document.createElement("span");
    added.className = [...el.classList].filter((name) => name !== "answer-option").join(" ");
    const style = twStyle(added);
    expect(style.borderWidth).toBe("");
    expect(style.padding).toBe("");
    expect(style.gap).toBe("");
  }
});

it("reserves the mark's slot before there is a mark", () => {
  // Revealing the verdict must not reflow the row.
  const { container, rerender } = row();
  const slotBefore = container.querySelectorAll("span").length;
  rerender(<OptionRow letter="A" text="Metaphase" state="correct" testid="opt" />);
  // The mark lands INSIDE the slot that was already there, so the row's
  // own children do not change in number.
  expect(container.querySelectorAll("span").length).toBe(slotBefore);
  expect(screen.getByTestId("opt").lastElementChild).toHaveClass("answer-option__mark");
  // The partial row is ours (the house row has no such state) and keeps
  // the same slot, with the half-filled badge in it.
  rerender(<OptionRow letter="A" text="Metaphase" state="partial" testid="opt" />);
  const slot = screen.getByTestId("opt").lastElementChild!;
  expect(slot).toHaveClass("answer-option__mark");
  expect(slot.querySelector('[role="img"]')).toHaveAccessibleName("Partly right");
});

it("stays reachable once the answer is marked", () => {
  // `aria-disabled`, not `disabled`: a disabled button is not focusable,
  // and a student reviewing their marked answer with the keyboard still
  // needs to reach the row they chose.
  const onSelect = vi.fn();
  row({ state: "chosen-wrong", disabled: true, onSelect });
  const el = screen.getByTestId("opt");
  expect(el).toHaveAttribute("aria-disabled", "true");
  expect(el).not.toHaveAttribute("disabled");
  fireEvent.click(el);
  expect(onSelect).not.toHaveBeenCalled();
});

it("answers the enclosing group about what is chosen", () => {
  const { rerender } = row({ state: "selected" });
  expect(screen.getByTestId("opt")).toHaveAttribute("aria-checked", "true");
  // `correct` on its own marks the right answer, which is not necessarily
  // the one the student picked — so the caller can say.
  rerender(
    <OptionRow letter="A" text="Metaphase" state="correct" checked={false} testid="opt" />,
  );
  expect(screen.getByTestId("opt")).toHaveAttribute("aria-checked", "false");
});

it("selects on click", () => {
  const onSelect = vi.fn();
  row({ onSelect });
  fireEvent.click(screen.getByTestId("opt"));
  expect(onSelect).toHaveBeenCalled();
});

it("never fades an unchosen option", () => {
  // An option the student did not pick is still one they have to read to
  // understand why it was not the answer, so it is never faded: the house
  // row quiets it with a text colour that still clears AA.
  row({ state: "muted" });
  const style = twStyle(screen.getByTestId("opt"));
  expect(style.opacity ?? "").toBe("");
});
