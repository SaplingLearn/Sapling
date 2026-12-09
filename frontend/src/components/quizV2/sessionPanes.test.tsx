// @vitest-environment jsdom
/**
 * The screens with no question on them, and what a quiz is called.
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

import { BuildingPane, quizTitle } from "./sessionPanes";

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
  render(<BuildingPane screen="loading" state={state(over)} onLeave={() => undefined} />);

it("titles the quiz by its concepts", () => {
  expect(quizTitle(CONCEPTS)).toBe("Recursion · Control Flow");
});

it("counts the rest once the title would wrap", () => {
  const many = [...CONCEPTS, { concept_id: "n3", name: "Pointers", mastery: 0.5 }];
  expect(quizTitle(many)).toBe("Recursion · Control Flow +1 more");
});

it("still has a title when it has no names", () => {
  expect(quizTitle([])).toBe("Your quiz");
});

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

it("draws the opening line for a session's page that has not been read", () => {
  render(<BuildingPane screen="opening" state={state({})} onLeave={() => undefined} />);
  expect(screen.getByTestId("quiz-v2-opening")).toBeInTheDocument();
});

it("draws nothing once there is a question", () => {
  const { container } = render(
    <BuildingPane screen="session" state={state({ phase: "answering" })} onLeave={() => undefined} />,
  );
  expect(container).toBeEmptyDOMElement();
});
