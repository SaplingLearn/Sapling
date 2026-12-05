// @vitest-environment jsdom
/**
 * Practice from your files (Phase 3b step 28; spec §6.8).
 *
 * The feature's whole promise is "your paper, new questions", and the two
 * ways it can break that promise are what these test: handing back the
 * original, and ignoring what the student unticked.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import type { QuizV2SourceSet } from "@/lib/quizV2/types";

import {
  PracticeBlueprintStep,
  PracticeFilesStep,
  PracticeReadingStep,
  SOURCE_KINDS,
} from "./QuizV2Practice";

afterEach(() => cleanup());

const FILES = [
  { id: "doc_1", title: "BIO 201 Midterm 1", meta: "PDF · 6 pages" },
  { id: "doc_2", title: "Problem set 4", meta: "PDF · 2 pages" },
];

const files = (props: Partial<React.ComponentProps<typeof PracticeFilesStep>> = {}) =>
  render(
    <PracticeFilesStep
      files={FILES}
      chosen={[]}
      kind="exam"
      onToggle={vi.fn()}
      onKind={vi.fn()}
      onNext={vi.fn()}
      {...props}
    />,
  );

const SET: QuizV2SourceSet = {
  id: "ss_1",
  kind: "exam",
  status: "ready",
  questions: [
    {
      id: "bp_1",
      set_id: "ss_1",
      position: 0,
      type: "mc",
      points: 4,
      skill: "identify the stage",
      stem_summary: "Which stage has the chromosomes at the equator?",
      include: true,
    },
    {
      id: "bp_2",
      set_id: "ss_1",
      position: 1,
      type: "calc",
      points: 6,
      skill: "compute the dilution",
      stem_summary: "Dilution from 2M to 0.5M",
      include: true,
    },
  ],
};

const blueprint = (props: Partial<React.ComponentProps<typeof PracticeBlueprintStep>> = {}) =>
  render(
    <PracticeBlueprintStep
      set={SET}
      excluded={[]}
      typeName={(key) => (key === "mc" ? "Multiple choice" : "Calculation")}
      onToggle={vi.fn()}
      onStart={vi.fn()}
      onBack={vi.fn()}
      {...props}
    />,
  );

// ── 8.1 / 8.2, the files ────────────────────────────────────────────────────

it("says it writes new questions rather than returning the paper", () => {
  // The student is handing over an exam. What happens to it is the first
  // thing they need to know, and "not the same questions back" is the
  // sentence that makes the feature safe to use on a paper they have not
  // had returned yet.
  files();
  expect(screen.getByTestId("quiz-v2-practice-files")).toHaveTextContent(
    "not the same questions back",
  );
});

it("offers §6.8's three kinds", () => {
  files();
  for (const kind of SOURCE_KINDS) {
    expect(screen.getByTestId(`quiz-v2-practice-kind-${kind.key}`)).toHaveTextContent(kind.label);
  }
});

it("names the way out of an empty library", () => {
  // A student with nothing uploaded cannot use this at all, and should
  // learn that here rather than by discovering a dead end.
  files({ files: [] });
  expect(screen.getByTestId("quiz-v2-practice-empty")).toHaveTextContent("Upload an exam");
});

it("holds Read until a file is chosen, and says how many", () => {
  const onNext = vi.fn();
  const { rerender } = files({ onNext });
  const read = screen.getByTestId("quiz-v2-practice-read");
  expect(read).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(read);
  expect(onNext).not.toHaveBeenCalled();

  rerender(
    <PracticeFilesStep
      files={FILES}
      chosen={["doc_1"]}
      kind="exam"
      onToggle={vi.fn()}
      onKind={vi.fn()}
      onNext={onNext}
    />,
  );
  expect(screen.getByTestId("quiz-v2-practice-count")).toHaveTextContent("1 file");
  fireEvent.click(screen.getByTestId("quiz-v2-practice-read"));
  expect(onNext).toHaveBeenCalled();
});

it("reports each file's chosen state to a screen reader", () => {
  files({ chosen: ["doc_2"] });
  expect(screen.getByTestId("quiz-v2-practice-file-doc_1")).toHaveAttribute(
    "aria-checked",
    "false",
  );
  expect(screen.getByTestId("quiz-v2-practice-file-doc_2")).toHaveAttribute(
    "aria-checked",
    "true",
  );
});

// ── 8.3, reading ────────────────────────────────────────────────────────────

it("says what is happening rather than spinning", () => {
  // A student who handed over a paper is entitled to know the quiz is
  // reading it rather than hanging.
  render(<PracticeReadingStep fileCount={2} />);
  const reading = screen.getByTestId("quiz-v2-practice-reading");
  expect(reading).toHaveTextContent("Reading your 2 files");
  expect(reading).toHaveAttribute("aria-live", "polite");
});

it("answers the no-answer-key question honestly", () => {
  // The honest version — that Sapling works the answers out and can be
  // wrong — is what makes flagging make sense later.
  render(<PracticeReadingStep fileCount={1} />);
  expect(screen.getByTestId("quiz-v2-practice-reading")).toHaveTextContent(
    "flag anything that looks wrong",
  );
});

// ── 8.4, the blueprint ──────────────────────────────────────────────────────

it("shows each question as a summary, with its type and points", () => {
  blueprint();
  const row = screen.getByTestId("quiz-v2-practice-row-bp_1");
  expect(row).toHaveTextContent("chromosomes at the equator");
  expect(row).toHaveTextContent("Multiple choice");
  expect(row).toHaveTextContent("4 points");
});

it("says a twin is coming back, not the question", () => {
  // A student expecting their paper and getting different numbers would
  // think it had misread them.
  blueprint();
  expect(screen.getByTestId("quiz-v2-practice-blueprint")).toHaveTextContent("twin");
  expect(screen.getByTestId("quiz-v2-practice-blueprint")).toHaveTextContent(
    "different numbers and context",
  );
});

it("counts only what is still ticked", () => {
  // The whole point of the screen: a forty-question final is not a quiz,
  // and a student picks the eight they got wrong.
  blueprint({ excluded: ["bp_2"] });
  expect(screen.getByTestId("quiz-v2-practice-start")).toHaveTextContent("Practise 1 twin");
  expect(screen.getByTestId("quiz-v2-practice-row-bp_2")).toHaveAttribute("aria-checked", "false");
});

it("refuses to start with everything unticked", () => {
  const onStart = vi.fn();
  blueprint({ excluded: ["bp_1", "bp_2"], onStart });
  const start = screen.getByTestId("quiz-v2-practice-start");
  expect(start).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(start);
  expect(onStart).not.toHaveBeenCalled();
});

it("explains a file it could not read, and why", () => {
  // "Nothing found" with no reason reads as the feature being broken.
  blueprint({ set: { ...SET, questions: [] } });
  expect(screen.getByTestId("quiz-v2-practice-none")).toHaveTextContent("handwriting");
});

it("offers the way back to the files", () => {
  const onBack = vi.fn();
  blueprint({ onBack });
  fireEvent.click(screen.getByTestId("quiz-v2-practice-back"));
  expect(onBack).toHaveBeenCalled();
});
