// @vitest-environment jsdom
/**
 * The session preview (Phase 3 step 13; spec §9.1, §10.3).
 *
 * The screen's whole job is to be honest about a quiz that already exists.
 * Everything on it is counted from the served items — the type mix, the
 * question count, the minutes — so the tests below are mostly about one
 * failure: a preview that promises a quiz other than the one behind it.
 * A student who agreed to twelve questions and got nine has been told
 * something untrue by the one screen that exists to tell them the truth.
 *
 * The second rule is that nothing here is measured yet. Backing out of the
 * preview must cost no attempt, which is why it is its own screen rather
 * than the first question with a confirm on top.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import {
  QuizV2Preview,
  previewTitle,
  recommendedMinutes,
  typeMix,
} from "./QuizV2Preview";
import type {
  QuizV2Item,
  QuizV2Session,
  QuizV2SessionConcept,
  QuizV2TypeInfo,
} from "@/lib/quizV2/types";

afterEach(() => cleanup());

const item = (id: string, type: string): QuizV2Item =>
  ({
    id,
    session_id: "qs_1",
    position: Number(id.slice(1)),
    type,
    difficulty: "medium",
    payload: {},
    recommended_ms: 60_000,
  }) as QuizV2Item;

const TYPES = [
  { key: "mc", name: "Multiple choice" },
  { key: "short", name: "Short answer" },
  { key: "calc", name: "Calculation" },
] as unknown as QuizV2TypeInfo[];

const CONCEPTS: QuizV2SessionConcept[] = [
  { concept_id: "n1", name: "Recursion", mastery: 0.28 },
  { concept_id: "n2", name: "Control Flow", mastery: 0.64 },
];

const SESSION = {
  id: "qs_1",
  entry: "builder",
  status: "ready",
  length: "standard",
  preset: "ai_next_exam",
  types: [],
  stopwatch_on: true,
  elapsed_ms: 0,
  budget_ms: 15 * 60_000,
} as unknown as QuizV2Session;

function view(props: Partial<React.ComponentProps<typeof QuizV2Preview>> = {}) {
  return render(
    <QuizV2Preview
      session={SESSION}
      items={[item("i1", "mc"), item("i2", "mc"), item("i3", "short")]}
      concepts={CONCEPTS}
      types={TYPES}
      lengthName="Standard"
      stopwatchOn
      onStopwatchChange={vi.fn()}
      onStart={vi.fn()}
      {...props}
    />,
  );
}

// ── the mix is the quiz's own, not a forecast ───────────────────────────────

it("counts the types the session actually holds", () => {
  expect(typeMix([item("i1", "mc"), item("i2", "short"), item("i3", "mc")], TYPES)).toEqual([
    { key: "mc", name: "Multiple choice", n: 2 },
    { key: "short", name: "Short answer", n: 1 },
  ]);
});

it("names a type it has no name for by its key rather than dropping it", () => {
  // A type the config has not caught up with is still a question the
  // student will be asked. Omitting it would make the counts add up to
  // less than the quiz.
  const mix = typeMix([item("i1", "brand-new")], TYPES);
  expect(mix).toEqual([{ key: "brand-new", name: "brand-new", n: 1 }]);
});

it("keeps the asking order when two types tie", () => {
  const mix = typeMix([item("i1", "short"), item("i2", "mc")], TYPES);
  expect(mix.map((t) => t.key)).toEqual(["short", "mc"]);
});

it("shows the question count the session will actually ask", () => {
  view();
  expect(screen.getByTestId("quiz-v2-preview-meta")).toHaveTextContent("3 questions");
});

it("says 'question' when there is one of them", () => {
  view({ items: [item("i1", "mc")] });
  // Three separate facts with their own glyphs, as the reference draws
  // them — not one run-on sentence joined by middots.
  expect(screen.getByTestId("quiz-v2-preview-meta")).toHaveTextContent("1 question");
});

it("draws a count per type", () => {
  view();
  expect(screen.getByTestId("quiz-v2-preview-type-mc")).toHaveTextContent("2");
  expect(screen.getByTestId("quiz-v2-preview-type-mc")).toHaveTextContent("Multiple choice");
});

// ── the time is the session's budget, not Setup's estimate ──────────────────

it("reads the minutes off the session's own budget", () => {
  expect(recommendedMinutes(15 * 60_000)).toBe(15);
});

it("never offers a zero-minute quiz", () => {
  // Four short questions can budget under thirty seconds, and "about 0 min"
  // reads as a broken screen rather than a quick one.
  expect(recommendedMinutes(20_000)).toBe(1);
  expect(recommendedMinutes(0)).toBe(1);
});

// ── the stopwatch is decided here (§9.1) ────────────────────────────────────

it("offers the stopwatch as a switch, not a checkbox", () => {
  view();
  expect(screen.getByTestId("quiz-v2-preview-stopwatch")).toHaveAttribute("role", "switch");
  expect(screen.getByTestId("quiz-v2-preview-stopwatch")).toHaveAttribute("aria-checked", "true");
});

it("hands the choice back rather than keeping it", () => {
  // The screen owns no state: `POST /start` carries the answer, so the
  // caller has to be the one that knows it.
  const onStopwatchChange = vi.fn();
  view({ onStopwatchChange });
  fireEvent.click(screen.getByTestId("quiz-v2-preview-stopwatch"));
  expect(onStopwatchChange).toHaveBeenCalledWith(false);
});

it("drops the time claim entirely when the stopwatch is off", () => {
  // Not "about 15 min" in grey: an untimed quiz has no recommended time,
  // and printing one anyway would be the screen arguing with the switch.
  view({ stopwatchOn: false });
  expect(screen.getByTestId("quiz-v2-preview-meta")).toHaveTextContent("Untimed");
  expect(screen.getByTestId("quiz-v2-preview-meta")).not.toHaveTextContent("min recommended");
});

it("says what being off means, not just that it is off", () => {
  view({ stopwatchOn: false });
  expect(screen.getByTestId("quiz-v2-preview-stopwatch-note")).toHaveTextContent(
    "Your time won't be tracked",
  );
});

it("says a student may go over the recommendation", () => {
  // The number is a guide. A student who reads it as a deadline rushes
  // questions we told them to think about.
  view();
  expect(screen.getByTestId("quiz-v2-preview-stopwatch-note")).toHaveTextContent("go over");
});

// ── the focus list ──────────────────────────────────────────────────────────

it("names the concepts and what they stand at", () => {
  view();
  const row = screen.getByTestId("quiz-v2-preview-concept-n1");
  expect(row).toHaveTextContent("Recursion");
  expect(row).toHaveTextContent("28% mastery");
});

it("leaves out the focus list rather than showing ids", () => {
  // `concepts` is absent on an older server. An empty section is better
  // than a list of node ids a student has never seen.
  view({ concepts: [] });
  expect(screen.queryByTestId("quiz-v2-preview-concepts")).toBeNull();
});

it("titles the quiz by its concepts", () => {
  expect(previewTitle(CONCEPTS)).toBe("Recursion · Control Flow");
});

it("counts the rest once the title would wrap", () => {
  const many = [...CONCEPTS, { concept_id: "n3", name: "Pointers", mastery: 0.5 }];
  expect(previewTitle(many)).toBe("Recursion · Control Flow +1 more");
});

it("still has a title when it has no names", () => {
  expect(previewTitle([])).toBe("Your quiz");
});

// ── §16.4: what the quiz could not do ───────────────────────────────────────

it("lists the types it had to swap out", () => {
  // §16.4: a type the student chose that the material could not support was
  // replaced by another one they chose. Saying so is the difference between
  // a quiz that ignored them and one that could not do what they asked.
  view({
    session: {
      ...SESSION,
      plan: { notes: ["Label isn't available for these concepts, so we used Sequence instead."] },
    } as unknown as QuizV2Session,
  });
  expect(screen.getByTestId("quiz-v2-preview-notes")).toHaveTextContent(
    "Label isn't available",
  );
});

it("says nothing when the quiz did exactly what was asked", () => {
  view();
  expect(screen.queryByTestId("quiz-v2-preview-notes")).toBeNull();
});

// ── starting, and backing out ───────────────────────────────────────────────

it("starts when asked", () => {
  const onStart = vi.fn();
  view({ onStart });
  fireEvent.click(screen.getByTestId("quiz-v2-preview-start"));
  expect(onStart).toHaveBeenCalled();
});

it("cannot be started twice while the first start is in flight", () => {
  view({ starting: true });
  expect(screen.getByTestId("quiz-v2-preview-start")).toBeDisabled();
});

it("names where Back goes", () => {
  const onBack = vi.fn();
  view({ onBack, backLabel: "Study Hub" });
  const back = screen.getByTestId("quiz-v2-preview-back");
  expect(back).toHaveAttribute("aria-label", "Back to Study Hub");
  fireEvent.click(back);
  expect(onBack).toHaveBeenCalled();
});

it("offers no back control when there is nowhere to go", () => {
  view();
  expect(screen.queryByTestId("quiz-v2-preview-back")).toBeNull();
});
