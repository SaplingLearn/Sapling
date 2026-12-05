// @vitest-environment jsdom
/**
 * The four surfaces that sit over a question (Phase 3b step 23).
 *
 * The rule they share is the one worth testing: **none of them may move
 * the question.** A student mid-answer who opens the study guide, is told
 * a hint rule, or mis-clicks the × has to find their work where they left
 * it. Nothing here asserts a pixel; what it asserts is that each one says
 * the thing that stops the student doing the wrong thing next.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import {
  LeaveDialog,
  QUIZ_SHORTCUTS,
  QuizToast,
  ShortcutsPanel,
  StudyGuideDrawer,
} from "./panels";

afterEach(() => cleanup());

// ── the shortcut card ───────────────────────────────────────────────────────

it("lists every shortcut the session actually binds", () => {
  render(<ShortcutsPanel onClose={vi.fn()} />);
  const card = screen.getByTestId("quiz-v2-shortcuts");
  for (const row of QUIZ_SHORTCUTS) {
    expect(card).toHaveTextContent(row.what);
    expect(card).toHaveTextContent(row.key);
  }
});

it("closes on Escape", () => {
  const onClose = vi.fn();
  render(<ShortcutsPanel onClose={onClose} />);
  fireEvent.keyDown(screen.getByTestId("quiz-v2-shortcuts"), { key: "Escape" });
  expect(onClose).toHaveBeenCalled();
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

// ── the toast ───────────────────────────────────────────────────────────────

it("waits its turn rather than interrupting", () => {
  // A student is reading a question; the reason Skip was dark is not more
  // urgent than that.
  render(<QuizToast text="Use all 3 hints to unlock Skip." onClose={vi.fn()} />);
  const toast = screen.getByTestId("quiz-v2-toast");
  expect(toast).toHaveAttribute("role", "status");
  expect(toast).toHaveAttribute("aria-live", "polite");
});

it("can be dismissed", () => {
  const onClose = vi.fn();
  render(<QuizToast text="Skipped. It comes back at the end." onClose={onClose} />);
  fireEvent.click(screen.getByTestId("quiz-v2-toast-close"));
  expect(onClose).toHaveBeenCalled();
});

// ── the leave dialog ────────────────────────────────────────────────────────

it("says the answers already count", () => {
  // A student who believes leaving throws the quiz away will sit through
  // questions they do not want to answer.
  render(<LeaveDialog answered={4} onLeave={vi.fn()} onStay={vi.fn()} />);
  const dialog = screen.getByTestId("quiz-v2-leave-dialog");
  expect(dialog).toHaveTextContent("4 answered questions count either way");
  expect(dialog).toHaveTextContent("pick this session back up");
});

it("counts one answer singular", () => {
  render(<LeaveDialog answered={1} onLeave={vi.fn()} onStay={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-leave-dialog")).toHaveTextContent(
    "1 answered question counts",
  );
});

it("says nothing is lost when nothing is answered yet", () => {
  render(<LeaveDialog answered={0} onLeave={vi.fn()} onStay={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-leave-dialog")).toHaveTextContent("Nothing is lost");
});

it("offers both ways out", () => {
  const onLeave = vi.fn();
  const onStay = vi.fn();
  render(<LeaveDialog answered={2} onLeave={onLeave} onStay={onStay} />);
  fireEvent.click(screen.getByTestId("quiz-v2-leave-confirm"));
  expect(onLeave).toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("quiz-v2-leave-stay"));
  expect(onStay).toHaveBeenCalled();
});
