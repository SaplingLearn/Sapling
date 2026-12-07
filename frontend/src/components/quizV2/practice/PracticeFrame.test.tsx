// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { PracticeFrame, SegGroup } from "./PracticeFrame";
import type { PracticeStage } from "./model";

afterEach(() => cleanup());

const frame = (stage: PracticeStage, extra = {}) =>
  render(
    <PracticeFrame stage={stage} {...extra}>
      <p>inside</p>
    </PracticeFrame>,
  );

it("titles the page and lists the four steps in the prototype's words", () => {
  frame("upload");
  expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Practice from your files");
  const steps = screen.getByTestId("quiz-v2-practice-steps");
  expect(steps).toHaveTextContent("1Upload2Review3Set up4Practice");
});

it.each([
  ["upload", 1],
  ["reading", 1],
  ["review", 2],
  ["settings", 3],
  ["library", 4],
] as const)("%s lights step %i and marks the ones before it done", (stage, n) => {
  frame(stage);
  for (let i = 1; i <= 4; i += 1) {
    const state = screen.getByTestId(`quiz-v2-practice-step-${i}`).getAttribute("data-state");
    expect(state).toBe(i === n ? "current" : i < n ? "done" : "next");
  }
  expect(screen.getByTestId(`quiz-v2-practice-step-${n}`)).toHaveAttribute("aria-current", "step");
});

it("carries the course chip and the way back when it is given them", () => {
  const onBack = vi.fn();
  frame("upload", { courseLabel: "BIO 201", onBack });
  expect(screen.getByTestId("quiz-v2-practice-course")).toHaveTextContent("BIO 201");
  fireEvent.click(screen.getByTestId("quiz-v2-practice-back-to-builder"));
  expect(onBack).toHaveBeenCalled();
  expect(screen.getByTestId("quiz-v2-practice-back-to-builder")).toHaveTextContent("Quiz Builder");
});

it("draws neither a chip nor a link it has nothing for", () => {
  frame("upload");
  expect(screen.queryByTestId("quiz-v2-practice-course")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-practice-back-to-builder")).toBeNull();
});

it("sits in the app shell, not a focus screen", () => {
  frame("upload");
  expect(document.querySelector("[data-quiz-session]")).toBeNull();
});

it("reports a choice group as radios, with the chosen one checked", () => {
  const onPick = vi.fn();
  render(
    <SegGroup
      label="Pick"
      columns={2}
      testid="seg"
      value="b"
      onPick={onPick}
      options={[
        { key: "a", title: "A", sub: "first" },
        { key: "b", title: "B" },
      ]}
    />,
  );
  expect(screen.getByRole("radiogroup", { name: "Pick" })).toBeInTheDocument();
  expect(screen.getByTestId("seg-a")).toHaveAttribute("aria-checked", "false");
  expect(screen.getByTestId("seg-b")).toHaveAttribute("aria-checked", "true");
  expect(screen.getByTestId("seg-a")).toHaveTextContent("first");
  fireEvent.click(screen.getByTestId("seg-a"));
  expect(onPick).toHaveBeenCalledWith("a");
});
