// @vitest-environment jsdom
/**
 * The surfaces that sit over a question.
 *
 * The rule they share is the one worth testing: **none of them may move
 * the question.** A student mid-answer who opens the study guide or the
 * shortcuts has to find their work where they left it. Nothing here asserts
 * a pixel; what it asserts is that each one says the thing that stops the
 * student doing the wrong thing next.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { Popover, PopoverAnchor } from "@/components/ui/Popover";

import { QUIZ_SHORTCUTS, ShortcutsPanel, StudyGuideDrawer, WhyThisQuestion } from "./panels";

afterEach(() => cleanup());

// ── the shortcut card ───────────────────────────────────────────────────────

/** The card is a popover's content, so it is drawn inside one, hung from
 *  an anchor, as `ShortcutsButton` hangs it from the keyboard button. */
function shortcutCard(onClose: () => void) {
  return render(
    <Popover open>
      <PopoverAnchor />
      <ShortcutsPanel onClose={onClose} />
    </Popover>,
  );
}

it("lists every shortcut the session actually binds", () => {
  shortcutCard(vi.fn());
  const card = screen.getByTestId("quiz-v2-shortcuts");
  for (const row of QUIZ_SHORTCUTS) {
    expect(card).toHaveTextContent(row.what);
    expect(card).toHaveTextContent(row.key);
  }
});

it("draws every key as the one shared key cap", () => {
  shortcutCard(vi.fn());
  const caps = screen.getByTestId("quiz-v2-shortcuts").querySelectorAll("kbd");
  expect(caps).toHaveLength(QUIZ_SHORTCUTS.length);
  expect(new Set([...caps].map((cap) => cap.className)).size).toBe(1);
});

it("calls the confidence control what the bar calls it", () => {
  expect(QUIZ_SHORTCUTS.map((row) => row.what)).toContain("How sure");
});

it("closes on Escape", () => {
  const onClose = vi.fn();
  shortcutCard(onClose);
  fireEvent.keyDown(screen.getByTestId("quiz-v2-shortcuts"), { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
});

it("is a named dialog that leaves focus where the student had it", () => {
  // It is read while they go on answering: opening it must not take their
  // place in the question.
  const before = document.activeElement;
  shortcutCard(vi.fn());
  expect(screen.getByRole("dialog", { name: "Keyboard shortcuts" })).toBe(
    screen.getByTestId("quiz-v2-shortcuts"),
  );
  expect(document.activeElement).toBe(before);
});

// ── the study-guide drawer ──────────────────────────────────────────────────

const SECTION = {
  position: "Section 2 of 9",
  title: "Mitosis",
  paragraphs: ["The stages run in a fixed order, and cohesin holds them together."],
  highlight: "cohesin holds them together",
  source: "Lecture 7, slide 14",
};

it("marks the sentence the question came from", () => {
  // "It is in here somewhere" is not help.
  render(<StudyGuideDrawer concept="Mitosis" section={SECTION} onClose={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-guide-mark")).toHaveTextContent("cohesin holds them together");
});

it("still shows the prose when the sentence is not in it", () => {
  // A highlight that does not match must not swallow the paragraph.
  render(
    <StudyGuideDrawer
      concept="Mitosis"
      section={{ ...SECTION, highlight: "not in this text" }}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByTestId("quiz-v2-guide")).toHaveTextContent("cohesin holds them together");
  expect(screen.queryByTestId("quiz-v2-guide-mark")).toBeNull();
});

it("says there is no guide rather than showing an empty drawer", () => {
  // A blank drawer reads as a guide that failed to load.
  render(<StudyGuideDrawer concept="Osmosis" section={null} onClose={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-guide-empty")).toHaveTextContent("no study guide for Osmosis");
});

it("says it is still looking while it looks", () => {
  render(<StudyGuideDrawer concept="Osmosis" section={null} loading onClose={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-guide-loading")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-guide-empty")).toBeNull();
});

// ── why this question ───────────────────────────────────────────────────────

it("gives the server's reasons, and names the source once", () => {
  render(
    <WhyThisQuestion
      concept="Mitosis"
      reasons={["It's on your next exam."]}
      excerpt="Cohesin holds them together."
      source="Lecture 7, slide 14"
    />,
  );
  expect(screen.getByTestId("quiz-v2-why-this-reasons")).toHaveTextContent("It's on your next exam.");
  expect(screen.getByTestId("quiz-v2-why-this-excerpt")).toHaveTextContent("Cohesin");
  expect(screen.getAllByText("Lecture 7, slide 14")).toHaveLength(1);
  expect(screen.getByTestId("quiz-v2-source").className).toContain("chip");
});

it("says the plain truth when the server gave no reason", () => {
  render(<WhyThisQuestion concept="Mitosis" reasons={[]} />);
  expect(screen.getByTestId("quiz-v2-why-this-plain")).toHaveTextContent(
    "It was next in this session's plan for Mitosis.",
  );
  expect(screen.queryByTestId("quiz-v2-source")).toBeNull();
});
