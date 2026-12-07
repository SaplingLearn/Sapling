// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { LibraryStep, type LibraryStepProps } from "./LibraryStep";
import { SUMMARIES } from "./fixtures";

afterEach(() => cleanup());

const view = (props: Partial<LibraryStepProps> = {}) =>
  render(
    <LibraryStep
      sets={SUMMARIES}
      onMakeAnother={vi.fn()}
      onOpenSet={vi.fn()}
      onOpenSession={vi.fn()}
      {...props}
    />,
  );

it("is titled Your practice, with Make another", () => {
  const onMakeAnother = vi.fn();
  view({ onMakeAnother });
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Your practice");
  fireEvent.click(screen.getByTestId("quiz-v2-practice-another"));
  expect(onMakeAnother).toHaveBeenCalled();
  expect(screen.getByTestId("quiz-v2-practice-another")).toHaveTextContent("Make another");
});

it("lists each practice set oldest first with its name, cite line and score", () => {
  view();
  const items = screen.getByTestId("quiz-v2-practice-sets").children;
  expect(items).toHaveLength(4);
  expect(items[0]).toHaveTextContent("Practice exam 1");
  expect(items[0]).toHaveTextContent("Twin of Midterm 1 · 18 questions");
  expect(items[0]).toHaveTextContent("72%score");
  expect(items[1]).toHaveTextContent("81%score");
  expect(items[2]).toHaveTextContent("Homework practice 1");
  expect(items[2]).toHaveTextContent("5/8so far");
  expect(items[3]).toHaveTextContent("not started");
});

it("offers Review on a finished set and Start on one that is not", () => {
  const onOpenSession = vi.fn();
  view({ onOpenSession });
  expect(screen.getByTestId("quiz-v2-practice-open-qs_1")).toHaveTextContent("Review");
  expect(screen.getByTestId("quiz-v2-practice-open-qs_3")).toHaveTextContent("Start");
  expect(screen.getByTestId("quiz-v2-practice-open-qs_4")).toHaveTextContent("Start");
  fireEvent.click(screen.getByTestId("quiz-v2-practice-open-qs_1"));
  expect(onOpenSession).toHaveBeenCalledWith("qs_1", true);
  fireEvent.click(screen.getByTestId("quiz-v2-practice-open-qs_3"));
  expect(onOpenSession).toHaveBeenCalledWith("qs_3", false);
});

it("draws no Start or Review when the screen gave it nothing to open them with", () => {
  view({ onOpenSession: undefined });
  expect(screen.queryByTestId("quiz-v2-practice-open-qs_1")).toBeNull();
});

it("charts the finished exams and reads the trend", () => {
  view();
  const card = screen.getByRole("complementary", { name: "How you're doing" });
  expect(card).toHaveTextContent("Practice exam scores");
  expect(screen.getByRole("img")).toHaveAccessibleName("Practice exam 1 72%, Practice exam 2 81%");
  expect(screen.getByTestId("quiz-v2-practice-trend")).toHaveTextContent("Up 9 points since your first try");
});

it("leaves the side card out until an exam is finished", () => {
  view({ sets: [SUMMARIES[1]] });
  expect(screen.queryByTestId("quiz-v2-practice-scores")).toBeNull();
});

it("has no trend line after one finished exam", () => {
  const one = { ...SUMMARIES[0], practice: [SUMMARIES[0].practice[0]] };
  view({ sets: [one] });
  expect(screen.getByTestId("quiz-v2-practice-scores")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-practice-trend")).toBeNull();
});

it("lists the files the sets came from, and opens one", () => {
  const onOpenSet = vi.fn();
  view({ onOpenSet });
  const list = screen.getByTestId("quiz-v2-practice-files-list");
  expect(list).toHaveTextContent("Your files");
  expect(screen.getByTestId("quiz-v2-practice-source-ss_exam")).toHaveTextContent("Midterm 1");
  expect(screen.getByTestId("quiz-v2-practice-source-ss_exam")).toHaveTextContent("2 questions");
  expect(screen.getByTestId("quiz-v2-practice-source-ss_hw")).toHaveTextContent("8 problems");
  fireEvent.click(screen.getByTestId("quiz-v2-practice-source-ss_hw"));
  expect(onOpenSet).toHaveBeenCalledWith("ss_hw");
});

it("adds a file by starting the upload again", () => {
  const onMakeAnother = vi.fn();
  view({ onMakeAnother });
  expect(screen.getByTestId("quiz-v2-practice-add-file")).toHaveTextContent("Add a file");
  fireEvent.click(screen.getByTestId("quiz-v2-practice-add-file"));
  expect(onMakeAnother).toHaveBeenCalled();
});

it("says so when files have been read but nothing made from them", () => {
  view({ sets: [{ ...SUMMARIES[0], practice: [] }] });
  expect(screen.getByTestId("quiz-v2-practice-library-empty")).toHaveTextContent(
    "You haven't made any practice from these files yet.",
  );
  expect(screen.queryByTestId("quiz-v2-practice-sets")).toBeNull();
  expect(screen.getByTestId("quiz-v2-practice-source-ss_exam")).toBeInTheDocument();
});

it("leaves out a file that could not be read", () => {
  view({ sets: [{ ...SUMMARIES[0], status: "failed" }] });
  expect(screen.queryByTestId("quiz-v2-practice-source-ss_exam")).toBeNull();
});
