// @vitest-environment jsdom
/**
 * The summary screen as a whole: the end of a quiz, inside the session
 * frame's column.
 *
 * The drawn pieces are tested beside `summaryParts`; what is worth pinning
 * here is the composition: that it is a plain stack with no page chrome of
 * its own, that each fact is said once, that there is one way out and it
 * says where it goes, and that every number is the server's or the main
 * round's, never made up on the way.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import type { QuizV2Item } from "@/lib/quizV2/types";

vi.mock("@/lib/usePrefersReducedMotion", () => ({ usePrefersReducedMotion: () => true }));

import { QuizV2Summary } from "./QuizV2Summary";

afterEach(() => cleanup());

function item(
  id: string,
  responses: Array<Record<string, unknown>>,
  extra: Record<string, unknown> = {},
): QuizV2Item {
  return {
    id,
    type: "multiple_choice",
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
  item("i1", [{ outcome: "correct", credit: 1 }]),
  item("i2", [{ outcome: "wrong", credit: 0 }, { round: "retry", outcome: "correct", credit: 1 }]),
  item("i3", [{ outcome: "partial", credit: 0.5, hints_used: 2 }], { is_returning: true }),
];

const MASTERY = [
  { concept_id: "a", name: "Mitosis", before: 0.36, after: 0.53 },
  { concept_id: "b", name: "Meiosis", before: 0.5, after: 0.5 },
  { concept_id: "c", name: "Genes", before: 0.25, after: 0.35 },
];

// ── the stack ───────────────────────────────────────────────────────────────

it("is a plain stack: the frame owns the column, the padding and the title", () => {
  render(<QuizV2Summary items={ITEMS} mastery={MASTERY} onRunAgain={vi.fn()} />);
  const root = screen.getByTestId("quiz-v2-summary");
  expect(root).toHaveTwStyle({ display: "flex", flexDirection: "column" });
  // No page padding, width, height or centring of its own, at any size.
  expect(root.className).not.toMatch(/(^|[\s:])(p[xytblr]?|max-w|min-h|mx)-/);
  // The TopBar carries the page title; the result heading sits under it.
  expect(screen.queryByRole("heading", { level: 1 })).toBeNull();
  const heading = screen.getByRole("heading", { level: 2, name: "Quiz complete" });
  expect(heading.className).toContain("h-serif");
  expect(heading.className).toContain("text-2xl");
});

it("goes result, counts, mastery, what next, then the actions", () => {
  render(
    <QuizV2Summary
      items={ITEMS}
      mastery={MASTERY}
      handoffs={[
        { key: "tutor", label: "Learn Genes", href: "/learn?concept=c", testId: "quiz-v2-summary-tutor-link" },
      ]}
     
      onRunAgain={vi.fn()}
    />,
  );
  const order = [
    "quiz-v2-summary-score",
    "quiz-v2-summary-hints",
    "quiz-v2-summary-mastery",
    "quiz-v2-summary-handoffs",
    "quiz-v2-summary-run-again",
  ].map((id) => screen.getByTestId(id));
  for (let i = 1; i < order.length; i += 1) {
    expect(
      order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  }
});

it("heads each section with a hairline and its name", () => {
  render(
    <QuizV2Summary
      items={ITEMS}
      mastery={MASTERY}
      handoffs={[
        { key: "study", label: "Practice what's due", href: "/study", testId: "quiz-v2-summary-study-link" },
      ]}
    />,
  );
  for (const name of ["Mastery", "What next"]) {
    const section = screen.getByRole("region", { name });
    expect(section).toHaveTwStyle({ borderTopWidth: "1px", paddingTop: "16px" });
    expect(screen.getByRole("heading", { level: 3, name }).className).toContain("label-micro");
  }
});

// ── each fact once ──────────────────────────────────────────────────────────

it("says the result once, in the sentence over the squares, with the retry fix", () => {
  render(<QuizV2Summary items={ITEMS} />);
  expect(screen.getByTestId("quiz-v2-squares-caption")).toHaveTextContent(
    "1 correct · 1 partly · 1 missed, 1 fixed on retry",
  );
  expect(screen.getByTestId("quiz-v2-square-retry-1")).toBeInTheDocument();
  // A square per question, then the divider and the one retry.
  expect(screen.getByTestId("quiz-v2-squares").children).toHaveLength(5);
  // The result block is the sentence and the squares, and no second score.
  const result = screen.getByTestId("quiz-v2-summary-score");
  expect(result).toContainElement(screen.getByTestId("quiz-v2-squares-caption"));
  expect(result).toContainElement(screen.getByTestId("quiz-v2-squares"));
  const text = screen.getByTestId("quiz-v2-summary").textContent ?? "";
  expect(text).not.toMatch(/\d+%/);
  expect(text).not.toMatch(/answered correctly/i);
});

it("names each concept once, in its mastery row", () => {
  render(<QuizV2Summary items={ITEMS} mastery={MASTERY} />);
  for (const change of MASTERY) {
    expect(screen.getAllByText(change.name, { exact: false })).toHaveLength(1);
  }
});

it("reports the hints and the skipped-and-returned as house stats", () => {
  render(<QuizV2Summary items={ITEMS} />);
  const hints = screen.getByTestId("quiz-v2-summary-hints");
  expect(hints).toHaveTextContent("Hints used");
  expect(hints).toHaveTextContent("2");
  const skipped = screen.getByTestId("quiz-v2-summary-skipped");
  expect(skipped).toHaveTextContent("Skipped and returned");
  expect(skipped).toHaveTextContent("1");
});

// ── mastery ─────────────────────────────────────────────────────────────────

it("draws a mastery row per concept from the server's numbers", () => {
  render(<QuizV2Summary items={ITEMS} mastery={MASTERY} />);
  const a = screen.getByTestId("quiz-v2-summary-mastery-a");
  expect(a).toHaveTextContent("was 36%");
  expect(a).toHaveTextContent("53%");
  expect(a).toHaveTextContent("+17 pts");
  expect(screen.getByTestId("quiz-v2-summary-mastery-b")).toHaveTextContent("Steady");
  expect(screen.getByTestId("quiz-v2-summary-mastery-b")).not.toHaveTextContent("Leveled up");
  // Crossing from struggling into learning is a level.
  expect(screen.getByTestId("quiz-v2-summary-mastery-c")).toHaveTextContent("Leveled up");
});

it("draws no mastery section when the server sent no meters", () => {
  render(<QuizV2Summary items={ITEMS} />);
  expect(screen.queryByTestId("quiz-v2-summary-mastery")).toBeNull();
  expect(screen.queryByText("Mastery")).toBeNull();
});

// ── the way out and the way on ──────────────────────────────────────────────

it("has one primary, and Run it again goes where the caller says", () => {
  const onRunAgain = vi.fn();
  render(<QuizV2Summary items={ITEMS} onRunAgain={onRunAgain} />);
  const again = screen.getByTestId("quiz-v2-summary-run-again");
  expect(again.className).toContain("btn--primary");
  expect(document.querySelectorAll(".btn--primary")).toHaveLength(1);
  fireEvent.click(again);
  expect(onRunAgain).toHaveBeenCalled();
});

it("leaves the way out to the frame: no exit link of its own", () => {
  render(<QuizV2Summary items={ITEMS} onRunAgain={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-summary-hub")).toBeNull();
  expect(screen.queryAllByRole("link")).toHaveLength(0);
});

it("keeps the actions one height: the house button's own", () => {
  render(
    <QuizV2Summary
      items={ITEMS}
      handoffs={[
        { key: "tutor", label: "Learn Genes", href: "/learn?concept=c", testId: "quiz-v2-summary-tutor-link" },
      ]}
     
      onRunAgain={vi.fn()}
    />,
  );
  for (const id of ["quiz-v2-summary-run-again", "quiz-v2-summary-tutor-link"]) {
    const action = screen.getByTestId(id);
    // Every one is a default-size `.btn`, with no height or size of its own.
    expect(action.className).toMatch(/(^|\s)btn(\s|$)/);
    expect(action.className).not.toMatch(/btn--(sm|lg|xl)|(^|\s)(h|min-h|py)-/);
  }
});

it("draws no action row when the caller gives it nothing to do", () => {
  render(<QuizV2Summary items={ITEMS} />);
  expect(screen.queryByRole("button")).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
});

it("offers the next steps the backend decided this result earns", () => {
  render(
    <QuizV2Summary
      items={ITEMS}
      handoffs={[
        { key: "tutor", label: "Learn Meiosis", href: "/learn?concept=n1", testId: "quiz-v2-summary-tutor-link" },
      ]}
    />,
  );
  const link = screen.getByTestId("quiz-v2-summary-tutor-link");
  expect(link).toHaveTextContent("Learn Meiosis");
  expect(link).toHaveAttribute("href", "/learn?concept=n1");
  expect(screen.getByTestId("quiz-v2-summary-handoffs")).toContainElement(link);
});

it("offers no next step when nothing became evidence", () => {
  // §19.3.6: sending a student to repair a concept the quiz did not
  // measure would be acting on a number we do not have. The backend sends
  // no exits, and the summary shows none rather than inventing one.
  render(<QuizV2Summary items={ITEMS} handoffs={[]} />);
  expect(screen.queryByTestId("quiz-v2-summary-handoffs")).toBeNull();
  expect(screen.queryByText("What next")).toBeNull();
});

// ── tone ────────────────────────────────────────────────────────────────────

it("does not congratulate", () => {
  // A summary that says "Great job!" after 34 of 50 is talking past the
  // student. The numbers are the praise when they are good.
  render(<QuizV2Summary items={ITEMS} mastery={MASTERY} />);
  const text = screen.getByTestId("quiz-v2-summary").textContent ?? "";
  expect(text).not.toMatch(/great job|well done|awesome|amazing/i);
});

it("throws no confetti", () => {
  const { container } = render(<QuizV2Summary items={ITEMS} />);
  expect(container.querySelectorAll("[class*=fall]")).toHaveLength(0);
});
