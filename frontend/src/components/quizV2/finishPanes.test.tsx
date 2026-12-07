// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { initialState } from "@/lib/quizV2/machine";
import type { QuizV2State } from "@/lib/quizV2/machine";
import type { QuizV2Item, QuizV2Session } from "@/lib/quizV2/types";

import { FinishPane, hubAfter, reviewResults } from "./finishPanes";

vi.mock("./QuizV2Summary", () => ({
  QuizV2Summary: ({ xpEnabled, typeNames }: { xpEnabled?: boolean; typeNames?: Record<string, string> }) => (
    <div data-testid="quiz-v2-summary" data-xp={String(xpEnabled)} data-types={JSON.stringify(typeNames)} />
  ),
}));

afterEach(cleanup);

const SESSION = {
  id: "qs_1", entry: "hub", status: "completed", length: "standard", preset: "exam_style",
  types: ["mc"], stopwatch_on: true, xp_delta: -12,
} as unknown as QuizV2Session;

function item(id: string, concept: string, outcome?: "correct" | "partial" | "wrong"): QuizV2Item {
  return {
    id, position: Number(id.slice(1)), type: "mc", concept_node_id: concept,
    payload: { prompt: `Prompt ${id}` },
    responses: outcome
      ? [{ round: "main", attempt: 1, outcome, credit: outcome === "correct" ? 1 : 0 }]
      : [],
  } as unknown as QuizV2Item;
}

function state(over: Partial<QuizV2State>): QuizV2State {
  return {
    ...initialState, sessionId: "qs_1", session: SESSION, finished: true,
    concepts: [{ concept_id: "n1", name: "Meiosis", mastery: 0.4 }],
    items: [item("i0", "n1", "correct"), item("i1", "n1", "partial"), item("i2", "n1")],
    ...over,
  };
}

const PROPS = { handoffs: [], score: null, onHub: () => undefined, onRunAgain: () => undefined };

it("draws nothing until the completion call is back", () => {
  // The answers of this sitting are on the server; a summary drawn before
  // they arrive would count every question as unanswered.
  render(<FinishPane state={state({ finished: false })} {...PROPS} />);
  expect(screen.getByTestId("quiz-v2-finishing")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-summary")).toBeNull();
});

it("ends a quiz on the summary, with the type names and whether XP is on", () => {
  render(
    <FinishPane
      state={state({ xp: { enabled: true, delta: 0, total: 40 } })}
      types={[{ key: "mc", name: "Multiple choice" } as never]}
      {...PROPS}
    />,
  );
  const summary = screen.getByTestId("quiz-v2-summary");
  expect(summary).toHaveAttribute("data-xp", "true");
  expect(summary).toHaveAttribute("data-types", JSON.stringify({ mc: "Multiple choice" }));
});

it("ends a quick review on its own screen", () => {
  render(
    <FinishPane
      state={state({ session: { ...SESSION, entry: "quick_review" } })}
      {...PROPS}
    />,
  );
  expect(screen.queryByTestId("quiz-v2-summary")).toBeNull();
  expect(screen.getByTestId("quiz-v2-review-done")).toBeInTheDocument();
});

it("lists a review's answered questions, and counts partly right as missed", () => {
  expect(reviewResults(state({}))).toEqual([
    { concept: "Meiosis", prompt: "Prompt i0", rating: "correct" },
    { concept: "Meiosis", prompt: "Prompt i1", rating: "missed" },
  ]);
});

it("tells the hub which session just ended", () => {
  expect(hubAfter("qs_1")).toBe("/study?after=qs_1");
  expect(hubAfter(null)).toBe("/study");
});
