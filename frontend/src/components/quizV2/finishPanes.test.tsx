// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { initialState } from "@/lib/quizV2/machine";
import type { QuizV2State } from "@/lib/quizV2/machine";
import type { QuizV2Item, QuizV2Session } from "@/lib/quizV2/types";

import { FinishPane } from "./finishPanes";

const summary = vi.hoisted(() => ({ props: null as Record<string, unknown> | null }));
vi.mock("./QuizV2Summary", () => ({
  QuizV2Summary: (props: Record<string, unknown>) => {
    summary.props = props;
    return <div data-testid="quiz-v2-summary" />;
  },
}));

afterEach(cleanup);

const SESSION = {
  id: "qs_1", entry: "hub", status: "completed", length: "standard", preset: "exam_style",
  types: ["mc"], stopwatch_on: true,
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

const PROPS = { handoffs: [], onRunAgain: () => undefined };

it("draws the summary's shape until the completion call is back", () => {
  // The answers of this sitting are on the server; a summary drawn before
  // they arrive would count every question as unanswered. Not a blank
  // screen either: a skeleton, named for a screen reader.
  render(<FinishPane state={state({ finished: false })} {...PROPS} />);
  const finishing = screen.getByTestId("quiz-v2-finishing");
  expect(finishing).toHaveAttribute("aria-busy", "true");
  expect(finishing).toHaveAccessibleName("Finishing your quiz");
  expect(finishing.className).not.toContain("sr-only");
  expect(finishing.querySelector(".skeleton, [class*=skeleton]")).not.toBeNull();
  expect(screen.queryByTestId("quiz-v2-summary")).toBeNull();
});

it("ends a quiz on the summary, passing exactly what the summary takes", () => {
  const onRunAgain = vi.fn();
  const now = state({});
  render(<FinishPane state={now} handoffs={[]} onRunAgain={onRunAgain} />);
  expect(screen.getByTestId("quiz-v2-summary")).toBeInTheDocument();
  expect(Object.keys(summary.props!).sort()).toEqual(["handoffs", "items", "mastery", "onRunAgain"]);
  expect(summary.props!.items).toBe(now.items);
  expect(summary.props!.onRunAgain).toBe(onRunAgain);
});

it("leaves the way out to the frame's top bar", () => {
  // One exit, in one place, on every state: the summary is given none of
  // its own.
  render(<FinishPane state={state({})} {...PROPS} />);
  expect(summary.props).not.toHaveProperty("exit");
});

it("ends a quick review on the summary, like every other quiz", () => {
  // A quick review is an ordinary session on the due concepts (owner
  // decision, 2026-12-08): it has no ending of its own.
  render(
    <FinishPane
      state={state({ session: { ...SESSION, entry: "quick_review" } })}
      {...PROPS}
    />,
  );
  expect(screen.getByTestId("quiz-v2-summary")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-review-done")).toBeNull();
});
