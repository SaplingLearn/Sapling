// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { ReadingStep } from "./ReadingStep";

afterEach(() => cleanup());

it("says it is reading, and is busy", () => {
  render(<ReadingStep fileCount={2} courseLabel="BIO 201" />);
  const frame = screen.getByTestId("quiz-v2-practice-reading");
  expect(frame).toHaveAttribute("aria-busy", "true");
  expect(screen.getByRole("heading", { level: 2 })).toHaveTextContent("Reading your files");
});

it("names the four steps in the prototype's words, with the course in the third", () => {
  render(<ReadingStep fileCount={2} courseLabel="BIO 201" />);
  const text = ["Reading 2 files", "Finding the questions", "Matching to BIO 201 concepts"].map(
    (label, i) => [screen.getByTestId(`quiz-v2-practice-reading-step-${i + 1}`), label] as const,
  );
  for (const [step, label] of text) expect(step).toHaveTextContent(label);
  expect(screen.getByTestId("quiz-v2-practice-reading-step-4")).toHaveTextContent(
    "Learning each question's style and points",
  );
});

it("says 1 file for one, and matches to the student's concepts without a course", () => {
  render(<ReadingStep fileCount={1} />);
  expect(screen.getByTestId("quiz-v2-practice-reading-step-1")).toHaveTextContent("Reading 1 file");
  expect(screen.getByTestId("quiz-v2-practice-reading-step-3")).toHaveTextContent(
    "Matching to your concepts",
  );
});

it("has the first step working and the rest waiting, with no invented progress", () => {
  render(<ReadingStep fileCount={2} />);
  expect(screen.getByTestId("quiz-v2-practice-reading-step-1")).toHaveAttribute("data-state", "active");
  for (const n of [2, 3, 4]) {
    expect(screen.getByTestId(`quiz-v2-practice-reading-step-${n}`)).toHaveAttribute(
      "data-state",
      "pending",
    );
  }
  expect(screen.queryByText(/%/)).toBeNull();
});

it("scans the third sheet", () => {
  render(<ReadingStep fileCount={2} />);
  expect(screen.getAllByTestId("quiz-v2-practice-scan")).toHaveLength(1);
});
