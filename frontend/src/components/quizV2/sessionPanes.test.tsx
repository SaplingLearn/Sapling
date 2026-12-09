// @vitest-environment jsdom
/**
 * The screens with no question on them.
 *
 * "Building your quiz" is also what a student sees for the moment a quiz
 * that was built earlier is being opened, and between the main round and
 * the retry questions. In both the writing is over, and the screen must
 * not claim a step that is not happening.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";

import { initialState } from "@/lib/quizV2/machine";
import type { QuizV2State } from "@/lib/quizV2/machine";

import { BuildingPane, sessionHref } from "./sessionPanes";

afterEach(cleanup);

const CONCEPTS = [
  { concept_id: "n1", name: "Recursion", mastery: 0.3 },
  { concept_id: "n2", name: "Control Flow", mastery: 0.6 },
];

const state = (over: Partial<QuizV2State>): QuizV2State => ({
  ...initialState,
  sessionId: "qs_1",
  phase: "building",
  concepts: CONCEPTS,
  ...over,
});

const building = (over: Partial<QuizV2State>) =>
  render(<BuildingPane screen="loading" state={state(over)} />);

it("follows the writing while it is going on", () => {
  building({ generation: "running", step: "write", stepDetail: "1 of 5" });
  expect(screen.getByTestId("quiz-v2-loading-status")).toHaveTextContent("Writing questions");
  expect(screen.getByTestId("quiz-v2-loading")).toHaveAttribute("data-waiting", "first");
});

it("says the quiz is ready when one built earlier is being opened", () => {
  // The Study hub's Resume card: this page never heard the generation, so
  // it holds no step, and "Reading slides and notes" would be untrue.
  building({ generation: "done", step: null });
  expect(screen.getByTestId("quiz-v2-loading-status")).toHaveTextContent("Ready");
  expect(screen.getByTestId("quiz-v2-loading-pct")).toHaveTextContent("100%");
});

it("says the same between the main round and the retry questions", () => {
  building({ phase: "retry-wait", begun: true, generation: "done", step: "check" });
  expect(screen.getByTestId("quiz-v2-loading-status")).toHaveTextContent("Ready");
  expect(screen.getByTestId("quiz-v2-loading")).toHaveAttribute("data-waiting", "next");
});

it("draws the question screen's shape for a session's page that has not been read", () => {
  // Not a blank screen, and not a second "Opening your quiz" line: a
  // skeleton of what comes next, named for a screen reader.
  render(<BuildingPane screen="opening" state={state({})} />);
  const opening = screen.getByTestId("quiz-v2-opening");
  expect(opening).toHaveAttribute("aria-busy", "true");
  expect(opening).toHaveAccessibleName("Opening your quiz");
  expect(opening).toHaveTextContent("");
  expect(opening.querySelector(".card")).not.toBeNull();
});

it("draws nothing once there is a question", () => {
  const { container } = render(
    <BuildingPane screen="session" state={state({ phase: "answering" })} />,
  );
  expect(container).toBeEmptyDOMElement();
});

it("keeps what says where the student came from in a session's address", () => {
  const params = new URLSearchParams("from=hub&return=%2Fstudy&course=c1&junk=1");
  expect(sessionHref("qs 1", params)).toBe("/quiz/session/qs%201?from=hub&return=%2Fstudy&course=c1");
  expect(sessionHref("qs_1", null)).toBe("/quiz/session/qs_1");
});
