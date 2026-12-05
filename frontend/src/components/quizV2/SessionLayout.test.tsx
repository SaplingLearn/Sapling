// @vitest-environment jsdom
/**
 * The shape of a question screen (Phase 3b step 22).
 *
 * Two things here are worth a test, and neither is a pixel:
 *
 * - **the bands do not scroll away.** The progress bar and the clock are
 *   the two things telling a student where they are; a long passage must
 *   scroll inside the body, not take them off screen.
 * - **the meta row says only what is true.** Every chip on it answers a
 *   question the student would otherwise ask, and a chip that appears when
 *   its answer is "no" is worse than no chip — "Retry round" on the main
 *   round would tell them they had already failed these once.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { twStyle } from "@/test-utils/twStyle";

import { SessionLayout } from "./SessionLayout";

afterEach(() => cleanup());

const view = (props: Partial<React.ComponentProps<typeof SessionLayout>> = {}) =>
  render(
    <SessionLayout progress={<div data-testid="p" />} meta={{ concept: "Mitosis" }} {...props}>
      <p>the question</p>
    </SessionLayout>,
  );

it("keeps the clock and the progress bar out of the scroll", () => {
  // The body scrolls; the header does not. A student reading a long
  // passage must not lose the two things telling them where they are.
  view();
  const body = screen.getByText("the question").parentElement?.parentElement;
  expect(twStyle(body!).overflowY).toBe("auto");
});

it("shows the concept it is asking about", () => {
  view({ meta: { concept: "Mitosis", conceptColor: "var(--state-progress)" } });
  expect(screen.getByTestId("quiz-v2-concept")).toHaveTextContent("Mitosis");
});

it("says a question came back from a skip", () => {
  // §9.2 re-serves it at the end. Without the chip the student meets a
  // question they already chose to put off, with no explanation.
  view({ meta: { concept: "Mitosis", returning: true } });
  expect(screen.getByTestId("quiz-v2-returning")).toHaveTextContent("Skipped earlier");
});

it("says nothing about a skip that did not happen", () => {
  view({ meta: { concept: "Mitosis" } });
  expect(screen.queryByTestId("quiz-v2-returning")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-retry-chip")).toBeNull();
});

it("marks the retry round", () => {
  view({ meta: { concept: "Mitosis", retry: true } });
  expect(screen.getByTestId("quiz-v2-retry-chip")).toHaveTextContent("Retry round");
});

it("names the per-question time for a screen reader", () => {
  // Visually it is a clock glyph and a number. Said aloud, a bare number
  // beside the session's total is two times and no labels.
  view({ meta: { concept: "Mitosis", itemTime: "0:42" } });
  expect(screen.getByTestId("quiz-v2-item-time")).toHaveTextContent("Time on this question");
  expect(screen.getByTestId("quiz-v2-item-time")).toHaveTextContent("0:42");
});

it("drops the per-question time with the stopwatch", () => {
  // A student who turned the clock off should not be shown one chip of it.
  view({ meta: { concept: "Mitosis", itemTime: null } });
  expect(screen.queryByTestId("quiz-v2-item-time")).toBeNull();
});

it("shows what they wagered, once they have", () => {
  view({ meta: { concept: "Mitosis", wager: "Fairly sure" } });
  expect(screen.getByTestId("quiz-v2-wager-chip")).toHaveTextContent("Fairly sure");
});

it("opens and closes the shortcut card from one button", () => {
  const onToggleShortcuts = vi.fn();
  const { rerender } = view({ onToggleShortcuts });
  const toggle = screen.getByTestId("quiz-v2-shortcuts-toggle");
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  fireEvent.click(toggle);
  expect(onToggleShortcuts).toHaveBeenCalled();
  rerender(
    <SessionLayout
      progress={<div />}
      meta={{ concept: "Mitosis" }}
      onToggleShortcuts={onToggleShortcuts}
      shortcutsOpen
      shortcuts={<div data-testid="card" />}
    >
      <p>the question</p>
    </SessionLayout>,
  );
  expect(screen.getByTestId("card")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-shortcuts-toggle")).toHaveAttribute("aria-expanded", "true");
});

it("keeps the progress bar centred with or without a way out", () => {
  // The header is a three-column grid. A missing × must leave its cell,
  // or the bar slides left on exactly the screens that have no leave.
  const { rerender } = view({ onLeave: vi.fn() });
  const withLeave = screen.getByTestId("quiz-v2-session").firstElementChild!.className;
  expect(screen.getByTestId("quiz-v2-leave")).toBeInTheDocument();
  rerender(
    <SessionLayout progress={<div />} meta={{ concept: "Mitosis" }}>
      <p>the question</p>
    </SessionLayout>,
  );
  expect(screen.queryByTestId("quiz-v2-leave")).toBeNull();
  expect(screen.getByTestId("quiz-v2-session").firstElementChild!.className).toBe(withLeave);
});
