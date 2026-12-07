// @vitest-environment jsdom
/**
 * The retry round's intro (Phase 3 step 14; spec §9.3).
 *
 * Two expectations have to be set before the round starts, and both are
 * counter-intuitive enough that getting them wrong makes the quiz look
 * broken rather than careful:
 *
 * - these are NOT the questions the student missed (§9.3 serves isomorphs),
 *   so a student expecting their own question back would think the quiz had
 *   lost track of what they got wrong;
 * - the misses that are not here are scheduled, not dropped.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import { QuizV2RetryIntro } from "./QuizV2RetryIntro";

afterEach(() => cleanup());

const view = (props: Partial<React.ComponentProps<typeof QuizV2RetryIntro>> = {}) =>
  render(
    <QuizV2RetryIntro
      count={3}
      savedToReview={0}
      onStart={vi.fn()}
      onSkip={vi.fn()}
      {...props}
    />,
  );

it("counts what is actually coming", () => {
  view({ count: 3 });
  expect(screen.getByTestId("quiz-v2-retry-title")).toHaveTextContent("3 questions to try again");
});

it("says 'question' when there is one", () => {
  view({ count: 1 });
  expect(screen.getByTestId("quiz-v2-retry-title")).toHaveTextContent("1 question to try again");
});

it("says the questions come back in a new form", () => {
  // §9.3 serves isomorphs. A student who is not told will read a different
  // question as the quiz having lost track of what they missed.
  view();
  expect(screen.getByTestId("quiz-v2-retry-lead")).toHaveTextContent("new form");
});

it("says the rest are scheduled, not dropped", () => {
  // The difference between "we lost them" and "they are due later".
  view({ count: 3, savedToReview: 2 });
  const line = screen.getByTestId("quiz-v2-retry-review");
  expect(line).toHaveTextContent("2 more concepts are in your review queue");
  expect(line).toHaveTextContent("when they are due");
});

it("counts concepts, singular", () => {
  view({ savedToReview: 1 });
  expect(screen.getByTestId("quiz-v2-retry-review")).toHaveTextContent(
    "1 more concept is in your review queue",
  );
});

it("makes the review-queue claim checkable", () => {
  const onReviewQueue = vi.fn();
  view({ savedToReview: 2, onReviewQueue });
  fireEvent.click(screen.getByTestId("quiz-v2-retry-review-link"));
  expect(onReviewQueue).toHaveBeenCalled();
});

it("says nothing about a queue that is empty", () => {
  view({ savedToReview: 0 });
  expect(screen.queryByTestId("quiz-v2-retry-review")).toBeNull();
});

it("offers no round when there is none, and still moves on", () => {
  // A disabled Start would be a dead end at the one point the student is
  // closest to finishing.
  const onSkip = vi.fn();
  view({ count: 0, onSkip });
  expect(screen.queryByTestId("quiz-v2-retry-start")).toBeNull();
  expect(screen.getByTestId("quiz-v2-retry-title")).toHaveTextContent("Nothing to retry");
  fireEvent.click(screen.getByTestId("quiz-v2-retry-skip"));
  expect(onSkip).toHaveBeenCalled();
});

it("starts the round", () => {
  const onStart = vi.fn();
  view({ onStart });
  fireEvent.click(screen.getByTestId("quiz-v2-retry-start"));
  expect(onStart).toHaveBeenCalled();
});

it("lets the student decline it", () => {
  // The round is optional. The misses are already evidence either way.
  const onSkip = vi.fn();
  view({ onSkip });
  fireEvent.click(screen.getByTestId("quiz-v2-retry-skip"));
  expect(onSkip).toHaveBeenCalled();
});

it("holds Start while the set is still being asked for", () => {
  view({ starting: true });
  expect(screen.getByTestId("quiz-v2-retry-start")).toBeDisabled();
});

const missed = [
  { item_id: "a", concept: "Meiosis", prompt: "How do sister chromatids differ?", type: "short" as const, reason: "sure" as const },
  { item_id: "b", concept: "", prompt: "Two carriers have 200 offspring.", type: "worked" as const, reason: null },
];

it("lists each missed question with its reason, in the frame's words", () => {
  view({ missed, moreSaved: 0 });
  expect(screen.getByTestId("quiz-v2-retry-eyebrow")).toHaveTextContent("Retry round");
  expect(screen.getByTestId("quiz-v2-retry-title")).toHaveTextContent(
    "2 questions to fix before you finish",
  );
  expect(screen.getByTestId("quiz-v2-retry-lead")).toHaveTextContent(
    "Get them right now and they count as fixed. No wager this time.",
  );
  expect(screen.getByTestId("quiz-v2-retry-missed-0")).toHaveTextContent("Meiosis");
  expect(screen.getByTestId("quiz-v2-retry-reason-0")).toHaveTextContent("You were sure");
  // No reason, no chip; no concept, no empty bold line.
  expect(screen.queryByTestId("quiz-v2-retry-reason-1")).toBeNull();
});

it("names the two keys as the frame does and wires them", () => {
  const onStart = vi.fn();
  const onSkip = vi.fn();
  view({ missed, onStart, onSkip });
  fireEvent.click(screen.getByTestId("quiz-v2-retry-start"));
  fireEvent.click(screen.getByTestId("quiz-v2-retry-skip"));
  expect(screen.getByTestId("quiz-v2-retry-start")).toHaveTextContent("Start retry");
  expect(screen.getByTestId("quiz-v2-retry-skip")).toHaveTextContent("Skip to results");
  expect(onStart).toHaveBeenCalled();
  expect(onSkip).toHaveBeenCalled();
});

it("says how many more questions went to the Quick Review, singular and plural", () => {
  view({ missed, moreSaved: 1 });
  expect(screen.getByTestId("quiz-v2-retry-review")).toHaveTextContent(
    "1 more question saved to your Quick Review",
  );
  cleanup();
  view({ missed, moreSaved: 3 });
  expect(screen.getByTestId("quiz-v2-retry-review")).toHaveTextContent(
    "3 more questions saved to your Quick Review",
  );
  cleanup();
  view({ missed, moreSaved: 0 });
  expect(screen.queryByTestId("quiz-v2-retry-review")).toBeNull();
});

it("uses the singular title for one", () => {
  view({ missed: [missed[0]] });
  expect(screen.getByTestId("quiz-v2-retry-title")).toHaveTextContent(
    "1 question to fix before you finish",
  );
});
