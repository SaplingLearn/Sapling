// @vitest-environment jsdom
/**
 * The summary screen as a whole (`Quiz Simulation.dc.html`'s `summary` frame).
 *
 * The drawn pieces are tested beside `summaryParts`; what is worth pinning
 * here is the composition: what shows and what is absent, and that every
 * number is the server's or the main round's, never made up on the way.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import type { QuizV2Item, QuizV2Session } from "@/lib/quizV2/types";

vi.mock("@/lib/usePrefersReducedMotion", () => ({ usePrefersReducedMotion: () => true }));

import { QuizV2Summary } from "./QuizV2Summary";

afterEach(() => cleanup());

const SESSION = { id: "qs_1", xp_delta: 206, budget_ms: 2700000 } as unknown as QuizV2Session;

function item(
  id: string,
  type: string,
  recommended: number,
  responses: Array<Record<string, unknown>>,
  extra: Record<string, unknown> = {},
): QuizV2Item {
  return {
    id,
    type,
    recommended_ms: recommended,
    responses: responses.map((r, i) => ({
      id: `${id}-${i}`,
      item_id: id,
      round: "main",
      attempt: 1,
      hints_used: 0,
      time_ms: 30_000,
      grader: "deterministic",
      ...r,
    })),
    ...extra,
  } as unknown as QuizV2Item;
}

const ITEMS = [
  item("i1", "multiple_choice", 45_000, [{ outcome: "correct", credit: 1, time_ms: 27_000 }]),
  item("i2", "case_study", 180_000, [{ outcome: "wrong", credit: 0, time_ms: 250_000 }, { round: "retry", outcome: "correct", credit: 1 }]),
  item("i3", "multiple_choice", 45_000, [{ outcome: "partial", credit: 0.5, hints_used: 2 }], {
    is_returning: true,
  }),
];

it("headlines with the course and scope when it has them", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} heading="BIO 201 · Meiosis" />);
  expect(screen.getByText("BIO 201 · Meiosis")).toBeInTheDocument();
  expect(screen.getByText("Session complete")).toBeInTheDocument();
});

it("shows the net XP signed, and nothing XP when it is off", () => {
  const { rerender } = render(<QuizV2Summary session={SESSION} items={ITEMS} xpEnabled />);
  expect(screen.getByTestId("quiz-v2-summary-xp")).toHaveTextContent("+206 XP");
  rerender(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.queryByTestId("quiz-v2-summary-xp")).toBeNull();
});

it("still shows a session that lost XP, in the same place", () => {
  const lost = { ...SESSION, xp_delta: -14 } as unknown as QuizV2Session;
  render(<QuizV2Summary session={lost} items={ITEMS} xpEnabled />);
  expect(screen.getByTestId("quiz-v2-summary-xp")).toHaveTextContent("−14 XP");
});

it("captions the squares the way the frame does, with the retry fix", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.getByTestId("quiz-v2-squares-caption")).toHaveTextContent(
    "1 correct · 1 partly · 1 missed, 1 fixed on retry",
  );
  expect(screen.getByTestId("quiz-v2-square-retry-1")).toBeInTheDocument();
});

it("reports the share answered correctly, the hints and the skipped-and-returned", () => {
  render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.getByTestId("quiz-v2-summary-score")).toHaveTextContent("50%");
  expect(screen.getByTestId("quiz-v2-summary-score")).toHaveTextContent("Answered correctly");
  expect(screen.getByTestId("quiz-v2-summary-hints")).toHaveTextContent("2");
  expect(screen.getByTestId("quiz-v2-summary-skipped")).toHaveTextContent("1");
  expect(screen.getByTestId("quiz-v2-summary-skipped")).toHaveTextContent("Skipped and returned");
});

it("draws a mastery row per concept from the server's numbers", () => {
  render(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      mastery={[
        { concept_id: "a", name: "Mitosis", before: 0.36, after: 0.53 },
        { concept_id: "b", name: "Meiosis", before: 0.5, after: 0.5 },
        { concept_id: "c", name: "Genes", before: 0.25, after: 0.35 },
      ]}
    />,
  );
  const a = screen.getByTestId("quiz-v2-summary-mastery-a");
  expect(a).toHaveTextContent("was 36%");
  expect(a).toHaveTextContent("53%");
  expect(a).toHaveTextContent("+17 pts");
  expect(screen.getByTestId("quiz-v2-summary-mastery-b")).toHaveTextContent("Steady");
  expect(screen.getByTestId("quiz-v2-summary-mastery-b")).not.toHaveTextContent("Leveled up");
  // Crossing from struggling into learning is a level.
  expect(screen.getByTestId("quiz-v2-summary-mastery-c")).toHaveTextContent("Leveled up");
});

it("charts the time against each question's recommended time and names the longest", () => {
  render(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      typeNames={{ case_study: "Case study", multiple_choice: "Multiple choice" }}
    />,
  );
  expect(screen.getByLabelText("Q2 Case study: 4:10, recommended 3:00, over")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-time-note")).toHaveTextContent(
    "Over the recommended time on 1 of 3 · longest: Q2 Case study, 4:10 (recommended 3:00)",
  );
});

it("draws no time chart when no time was kept", () => {
  const untimed = ITEMS.map((it) => ({
    ...it,
    responses: it.responses?.map((r) => ({ ...r, time_ms: 0 })),
  })) as QuizV2Item[];
  render(<QuizV2Summary session={SESSION} items={untimed} />);
  expect(screen.queryByTestId("quiz-v2-time-chart")).toBeNull();
});

it("draws nothing for what you learned until the server writes it", () => {
  const { rerender } = render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(screen.queryByText("What you learned")).toBeNull();
  rerender(
    <QuizV2Summary
      session={SESSION}
      items={ITEMS}
      learned={[{ name: "Mitosis", text: "The stages run in a fixed order." }]}
    />,
  );
  expect(screen.getByText("What you learned")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-learned")).toHaveTextContent(
    "Mitosis. The stages run in a fixed order.",
  );
});

it("has the two keys, and Run it again goes where the caller says", () => {
  const onHub = vi.fn();
  const onRunAgain = vi.fn();
  render(<QuizV2Summary session={SESSION} items={ITEMS} onHub={onHub} onRunAgain={onRunAgain} />);
  expect(screen.getByTestId("quiz-v2-summary-hub")).toHaveTextContent("Back to study hub");
  fireEvent.click(screen.getByTestId("quiz-v2-summary-run-again"));
  expect(onRunAgain).toHaveBeenCalled();
});

it("does not throw confetti under reduced motion", () => {
  const { container } = render(<QuizV2Summary session={SESSION} items={ITEMS} />);
  expect(container.querySelectorAll("[class*=fall]")).toHaveLength(0);
});
