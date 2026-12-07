// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { EXAM, HOMEWORK, typeName } from "./fixtures";
import { SettingsStep, type SettingsStepProps } from "./SettingsStep";

afterEach(() => cleanup());

const view = (props: Partial<SettingsStepProps> = {}) =>
  render(
    <SettingsStep
      sets={[EXAM, HOMEWORK]}
      excluded={{ ss_exam: ["ss_exam_2"] }}
      choice="ss_exam"
      onChoice={vi.fn()}
      stopwatch
      onStopwatch={vi.fn()}
      typeName={typeName}
      onMake={vi.fn()}
      {...props}
    />,
  );

it("offers what to make, one choice per file, in the prototype's words", () => {
  view();
  const group = screen.getByRole("radiogroup", { name: "What to make" });
  expect(group).toBeInTheDocument();
  expect(screen.getByTestId(`quiz-v2-practice-make-opts-ss_exam`)).toHaveTextContent(
    "Practice examCopies Midterm 1: same types, topics, points and length.",
  );
  expect(screen.getByTestId(`quiz-v2-practice-make-opts-ss_hw`)).toHaveTextContent(
    "Homework setA twin of every problem in Homework 4.",
  );
  expect(screen.getByTestId("quiz-v2-practice-make-opts-ss_exam")).toHaveAttribute("aria-checked", "true");
});

it("changes what is made", () => {
  const onChoice = vi.fn();
  view({ onChoice });
  fireEvent.click(screen.getByTestId("quiz-v2-practice-make-opts-ss_hw"));
  expect(onChoice).toHaveBeenCalledWith("ss_hw");
});

it("draws no choice of what to make when there is one file", () => {
  view({ sets: [EXAM] });
  expect(screen.queryByRole("radiogroup", { name: "What to make" })).toBeNull();
});

it("does not draw controls the server has nothing behind", () => {
  view();
  for (const label of ["How close to the original?", "What to cover", "How many sets?", "Mixed"]) {
    expect(screen.queryByText(label)).toBeNull();
  }
});

it("summarises the exam: title, ticked questions and points, types, and the cite line", () => {
  view();
  expect(screen.getByTestId("quiz-v2-practice-summary-title")).toHaveTextContent("Practice exam");
  expect(screen.getByTestId("quiz-v2-practice-summary-meta")).toHaveTextContent("2 questions · 10 points");
  const bar = screen.getByTestId("quiz-v2-practice-summary-types");
  expect(bar).toHaveAttribute("data-by", "points");
  expect(bar).toHaveTextContent("Multiple choice 1 · 4 pts");
  expect(screen.getByTestId("quiz-v2-practice-summary")).toHaveTextContent(
    "Same topics and balance as your file. Each question cites the one it's a twin of.",
  );
});

it("summarises homework by problems, without points", () => {
  view({ choice: "ss_hw" });
  expect(screen.getByTestId("quiz-v2-practice-summary-title")).toHaveTextContent("Homework practice set");
  expect(screen.getByTestId("quiz-v2-practice-summary-meta")).toHaveTextContent("2 problems");
  expect(screen.getByTestId("quiz-v2-practice-summary-meta")).not.toHaveTextContent("points");
});

it("has the stopwatch on by default, with the recommended-time line", () => {
  view();
  const sw = screen.getByRole("switch");
  expect(sw).toHaveAttribute("aria-checked", "true");
  expect(sw).toHaveTextContent("Stopwatch");
  expect(screen.getByTestId("quiz-v2-practice-stopwatch-sub")).toHaveTextContent(
    "Recommended time per problem",
  );
});

it("says time is not tracked when the stopwatch is off, and reports the toggle", () => {
  const onStopwatch = vi.fn();
  view({ stopwatch: false, onStopwatch });
  expect(screen.getByRole("switch")).toHaveAttribute("aria-checked", "false");
  expect(screen.getByTestId("quiz-v2-practice-stopwatch-sub")).toHaveTextContent(
    "Off. Your time won't be tracked.",
  );
  fireEvent.click(screen.getByRole("switch"));
  expect(onStopwatch).toHaveBeenCalledWith(true);
});

it("makes the practice with the button the prototype ends on", () => {
  const onMake = vi.fn();
  view({ onMake });
  const make = screen.getByTestId("quiz-v2-practice-start");
  expect(make).toHaveTextContent("Make my practice");
  fireEvent.click(make);
  expect(onMake).toHaveBeenCalled();
});

it("holds the button while it builds, and says so", () => {
  const onMake = vi.fn();
  view({ busy: true, onMake });
  const make = screen.getByTestId("quiz-v2-practice-start");
  expect(make).toHaveTextContent("Building…");
  fireEvent.click(make);
  expect(onMake).not.toHaveBeenCalled();
});

it("holds the button when the chosen file has nothing ticked", () => {
  const onMake = vi.fn();
  view({ sets: [EXAM], excluded: { ss_exam: EXAM.questions.map((q) => q.id) }, onMake });
  expect(screen.getByTestId("quiz-v2-practice-start")).toHaveAttribute("aria-disabled", "true");
});

it("offers only the files that still have questions to make from", () => {
  view({ excluded: { ss_hw: HOMEWORK.questions.map((q) => q.id) } });
  expect(screen.queryByRole("radiogroup", { name: "What to make" })).toBeNull();
  expect(screen.getByTestId("quiz-v2-practice-summary-title")).toHaveTextContent("Practice exam");
});

it("says a save failed where the student is", () => {
  view({ note: "We could not save your changes. Try again." });
  expect(screen.getByRole("alert")).toHaveTextContent("We could not save your changes");
});
