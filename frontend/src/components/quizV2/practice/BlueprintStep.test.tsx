// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { BlueprintStep, type BlueprintStepProps } from "./BlueprintStep";
import { EXAM, HOMEWORK, typeName } from "./fixtures";

afterEach(() => cleanup());

const view = (props: Partial<BlueprintStepProps> = {}) =>
  render(
    <BlueprintStep
      sets={[EXAM, HOMEWORK]}
      active={0}
      onTab={vi.fn()}
      excluded={{ ss_exam: ["ss_exam_2"] }}
      onToggle={vi.fn()}
      typeName={typeName}
      onNext={vi.fn()}
      onBackToFiles={vi.fn()}
      {...props}
    />,
  );

it("has a tab per file, named for the file with its kind beside it", () => {
  view();
  const tabs = screen.getByRole("tablist", { name: "Source file" });
  expect(within(tabs).getByTestId("quiz-v2-practice-tab-ss_exam")).toHaveTextContent("Midterm 1Past exam");
  expect(within(tabs).getByTestId("quiz-v2-practice-tab-ss_hw")).toHaveTextContent("Homework 4Homework");
  expect(screen.getByTestId("quiz-v2-practice-tab-ss_exam")).toHaveAttribute("aria-selected", "true");
  expect(screen.getByTestId("quiz-v2-practice-tab-ss_hw")).toHaveAttribute("aria-selected", "false");
});

it("switches file with the tabs", () => {
  const onTab = vi.fn();
  view({ onTab });
  fireEvent.click(screen.getByTestId("quiz-v2-practice-tab-ss_hw"));
  expect(onTab).toHaveBeenCalledWith(1);
});

it("titles the page with the file and counts questions, points, concepts and types", () => {
  view();
  expect(screen.getByTestId("quiz-v2-practice-blueprint-title")).toHaveTextContent("Midterm 1");
  const stats = screen.getByTestId("quiz-v2-practice-stats");
  expect(stats).toHaveTextContent("3questions");
  expect(stats).toHaveTextContent("12points");
  expect(stats).toHaveTextContent("2concepts");
  expect(stats).toHaveTextContent("2question types");
});

it("weighs the type bar by points on an exam, and by count on homework", () => {
  const { rerender } = view();
  const bar = screen.getByTestId("quiz-v2-practice-types");
  expect(bar).toHaveAttribute("data-by", "points");
  expect(bar).toHaveTextContent("Multiple choice 1 · 4 pts");
  expect(bar).toHaveTextContent("Calculate 1 · 6 pts");
  rerender(
    <BlueprintStep
      sets={[EXAM, HOMEWORK]}
      active={1}
      onTab={vi.fn()}
      excluded={{}}
      onToggle={vi.fn()}
      typeName={typeName}
      onNext={vi.fn()}
      onBackToFiles={vi.fn()}
    />,
  );
  expect(screen.getByTestId("quiz-v2-practice-types")).toHaveAttribute("data-by", "count");
  expect(screen.getByTestId("quiz-v2-practice-stats")).toHaveTextContent("2problems");
  expect(screen.getByTestId("quiz-v2-practice-stats")).not.toHaveTextContent("points");
});

it("lists topics with their share of what is ticked", () => {
  view();
  expect(screen.getByTestId("quiz-v2-practice-topics")).toHaveTextContent("Osmosis60%");
  expect(screen.getByTestId("quiz-v2-practice-topics")).toHaveTextContent("Meiosis40%");
});

it("lists every question with its number, summary, type, concept and points", () => {
  view();
  const rows = screen.getByTestId("quiz-v2-practice-rows");
  expect(within(rows).getAllByRole("checkbox")).toHaveLength(3);
  const first = screen.getByTestId("quiz-v2-practice-preview-ss_exam_0");
  expect(first).toHaveTextContent("Q1");
  expect(first).toHaveTextContent("Which stage has the chromosomes at the equator?");
  expect(first).toHaveTextContent("Multiple choice");
  expect(first).toHaveTextContent("Meiosis");
  expect(first).toHaveTextContent("4 pts");
});

it("counts how many are used and shows an unticked row as off", () => {
  view();
  expect(screen.getByTestId("quiz-v2-practice-used")).toHaveTextContent("2 of 3 used for practice");
  expect(screen.getByLabelText("Use Q3 in practice")).toHaveAttribute("aria-checked", "false");
  expect(screen.getByLabelText("Use Q1 in practice")).toHaveAttribute("aria-checked", "true");
});

it("reports a tick to the set it belongs to", () => {
  const onToggle = vi.fn();
  view({ onToggle });
  fireEvent.click(screen.getByTestId("quiz-v2-practice-row-ss_exam_1"));
  expect(onToggle).toHaveBeenCalledWith("ss_exam", "ss_exam_1");
});

it("previews the picked question, cites it, and shows what is kept and what changes", () => {
  view();
  expect(screen.getByRole("complementary", { name: "Twin problem preview" })).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-practice-cite")).toHaveTextContent("Midterm 1 · Q1");
  fireEvent.click(screen.getByTestId("quiz-v2-practice-preview-ss_exam_1"));
  expect(screen.getByTestId("quiz-v2-practice-cite")).toHaveTextContent("Midterm 1 · Q2");
  expect(screen.getByTestId("quiz-v2-practice-original")).toHaveTextContent(
    "Water potential of a cell in a salt solution",
  );
  const kept = screen.getByTestId("quiz-v2-practice-kept");
  expect(kept).toHaveTextContent("Kept the same");
  expect(kept).toHaveTextContent("Calculate");
  expect(kept).toHaveTextContent("Osmosis");
  expect(kept).toHaveTextContent("6 points");
  expect(screen.getByTestId("quiz-v2-practice-twin")).toHaveTextContent(
    "Changed: new numbers or a new example, so the answer is different but the method is the same.",
  );
});

it("never shows a twin's text, because none exists yet", () => {
  view();
  expect(screen.getByTestId("quiz-v2-practice-twin")).not.toHaveTextContent("Sapling's twin");
});

it("cites a homework problem as a problem", () => {
  view({ active: 1, excluded: {} });
  expect(screen.getByTestId("quiz-v2-practice-cite")).toHaveTextContent("Homework 4 · problem 1");
  expect(screen.getByTestId("quiz-v2-practice-kept")).not.toHaveTextContent("points");
});

it("moves on with Make practice", () => {
  const onNext = vi.fn();
  view({ onNext });
  const make = screen.getByTestId("quiz-v2-practice-make");
  expect(make).toHaveTextContent("Make practice");
  fireEvent.click(make);
  expect(onNext).toHaveBeenCalled();
});

it("refuses to move on with everything unticked in every file", () => {
  const onNext = vi.fn();
  view({
    onNext,
    excluded: {
      ss_exam: EXAM.questions.map((q) => q.id),
      ss_hw: HOMEWORK.questions.map((q) => q.id),
    },
  });
  const make = screen.getByTestId("quiz-v2-practice-make");
  expect(make).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(make);
  expect(onNext).not.toHaveBeenCalled();
});

it("moves on when one file is empty but another has questions", () => {
  const onNext = vi.fn();
  view({ onNext, excluded: { ss_exam: EXAM.questions.map((q) => q.id) } });
  fireEvent.click(screen.getByTestId("quiz-v2-practice-make"));
  expect(onNext).toHaveBeenCalled();
});

it("explains a file with nothing readable on it", () => {
  view({ sets: [{ ...EXAM, status: "failed", questions: [] }], active: 0, excluded: {} });
  expect(screen.getByTestId("quiz-v2-practice-none")).toHaveTextContent("handwriting");
  expect(screen.queryByTestId("quiz-v2-practice-rows")).toBeNull();
  expect(screen.getByTestId("quiz-v2-practice-make")).toHaveAttribute("aria-disabled", "true");
});

it("goes back to the files", () => {
  const onBackToFiles = vi.fn();
  view({ onBackToFiles });
  fireEvent.click(screen.getByTestId("quiz-v2-practice-back"));
  expect(onBackToFiles).toHaveBeenCalled();
});
