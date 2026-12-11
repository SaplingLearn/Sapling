// @vitest-environment jsdom
/**
 * Feedback on an answer (Phase 3 step 10; spec §5.1, §5.4, §9.2): the
 * banner, the footer's way forward, and what "Why?" opens.
 *
 * This is the moment a student is most likely to learn something, and the
 * moment they are most likely to decide the quiz is unfair. Most of these
 * tests are about the second risk, because it is the one that quietly ends
 * a student's use of the product:
 *
 * - a flat mastery bar with no explanation reads as being cheated;
 * - an honest "I missed it" that seemed to cost mastery teaches dishonesty;
 * - the answer shown beside a "Try again" button makes the retry a sham.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import {
  CheckFailed,
  Feedback,
  FeedbackCta,
  FeedbackDetails,
  NOTICE,
  percent,
  revealsKey,
  toneFor,
  verdictLabel,
} from "./Feedback";
import type { QuizV2AnswerResult } from "@/lib/quizV2/types";

afterEach(() => cleanup());

function result(over: Partial<QuizV2AnswerResult> = {}): QuizV2AnswerResult {
  return {
    outcome: "correct",
    credit: 1,
    feedback: { verdict: "correct", explanation: "Because the enzyme denatures.", parts: [] },
    key: { correct: 1 },
    mastery: {
      moved: true,
      concepts: [{ concept_id: "n1", name: "Photosynthesis", before: 0.52, after: 0.64 }],
    },
    can_try_again: false,
    ...over,
  } as QuizV2AnswerResult;
}

// ── the verdict ─────────────────────────────────────────────────────────────

it("uses the design handoff's banner words verbatim", () => {
  // `Quiz Shell.dc.html`. Kept word for word per the handoff's own rule,
  // and better than the alternatives anyway: this card is read by someone
  // who has just got it wrong, and there is no information in a harsher
  // word than "Not quite".
  expect(verdictLabel("correct")).toBe("Nice work!");
  expect(verdictLabel("partial")).toBe("Almost there");
  expect(verdictLabel("wrong")).toBe("Not quite");
});

it("shows the explanation", () => {
  render(<Feedback result={result()} />);
  expect(screen.getByTestId("quiz-v2-explanation")).toHaveTextContent("denatures");
});

it("announces itself politely", () => {
  // New content after an action, so it is announced — but `polite`, so a
  // student still reading the question is not cut off mid-sentence.
  render(<Feedback result={result()} />);
  expect(screen.getByTestId("quiz-v2-feedback")).toHaveAttribute("aria-live", "polite");
});

// ── mastery: "didn't count" is a rule, not a failure ────────────────────────

it("shows the mastery move, behind Why?", () => {
  render(<FeedbackDetails result={result()} />);
  expect(screen.getByTestId("quiz-v2-mastery-n1")).toHaveTextContent("52% → 64%");
});

it("says why mastery did not move, behind Why?", () => {
  // An unexplained flat bar after a correct answer reads as the app being
  // broken or the student being cheated.
  //
  // `unmoved_reason` is a CODE on the wire (§8.2's exclusions, the list in
  // `services/quiz_v2/evidence.py`), not a sentence — this fixture used to
  // hand it prose, which is why nothing caught the card printing
  // `not_verified` under a green tick. The words come from
  // `lib/quizV2/unmoved`.
  render(
    <FeedbackDetails
      result={result({
        mastery: { moved: false, unmoved_reason: "reported", concepts: [] },
      })}
    />,
  );
  expect(screen.getByTestId("quiz-v2-why-panel")).toContainElement(screen.getByTestId("quiz-v2-unmoved"));
  expect(screen.getByTestId("quiz-v2-unmoved")).toHaveTextContent(
    "doesn't count towards your mastery",
  );
});

it("keeps the reason out of the verdict, where it stood under every answer", () => {
  // Said once, where the mastery change is shown. Under every verdict it
  // was a line nobody read, and it made the verdict a third taller.
  render(
    <Feedback
      result={result({
        mastery: { moved: false, unmoved_reason: "not_verified", concepts: [] },
      })}
    />,
  );
  expect(screen.queryByTestId("quiz-v2-unmoved")).toBeNull();
  expect(screen.getByTestId("quiz-v2-feedback")).not.toHaveTextContent("mastery");
});

it("prints no code when it has no words for one", () => {
  // A server newer than this build sends a reason this one has never
  // heard of. No message beats a leaked identifier on the screen.
  render(
    <FeedbackDetails
      result={result({
        mastery: { moved: false, unmoved_reason: "some_new_rule", concepts: [] },
      })}
    />,
  );
  expect(screen.queryByTestId("quiz-v2-unmoved")).toBeNull();
  expect(screen.getByTestId("quiz-v2-why-panel")).not.toHaveTextContent("some_new_rule");
});

it("says nothing about unmoved mastery when it did move", () => {
  render(<FeedbackDetails result={result()} />);
  expect(screen.queryByTestId("quiz-v2-unmoved")).toBeNull();
});

it("renders a concept whose meter stayed put without a misleading arrow", () => {
  render(
    <FeedbackDetails
      result={result({
        mastery: {
          moved: true,
          concepts: [{ concept_id: "n1", name: "Osmosis", before: 0.4, after: 0.4 }],
        },
      })}
    />,
  );
  expect(screen.getByTestId("quiz-v2-mastery-n1")).not.toHaveTextContent("→");
});

// ── part marks ──────────────────────────────────────────────────────────────

it("marks each part, and leaves the answer to the question, which shows it in place", () => {
  render(
    <FeedbackDetails
      result={result({
        outcome: "partial",
        feedback: {
          verdict: "partial",
          explanation: "",
          parts: [
            { label: "Step 1", correct: true, credit: 1 },
            { label: "Step 2", correct: false, credit: 0, expected: "9.8" },
          ],
        },
      })}
    />,
  );
  const parts = screen.getByTestId("quiz-v2-parts");
  expect(parts).toHaveTextContent("Step 1");
  expect(parts).toHaveTextContent("Step 2");
  // The renderer reveals the right answer in place after the final verdict;
  // printing it here as well said it twice.
  expect(parts).not.toHaveTextContent("9.8");
  expect(parts).not.toHaveTextContent("Answer:");
});

it("does not draw an undecided part as wrong", () => {
  // `null` is "the grader did not decide", which is not "no". A cross there
  // tells a student they got something wrong that nobody judged.
  render(
    <FeedbackDetails
      result={result({
        feedback: {
          verdict: "ungraded",
          explanation: "",
          parts: [
            { label: "Step 1", correct: true, credit: 1 },
            { label: "Step 2", correct: null, credit: 0 },
          ],
        },
      })}
    />,
  );
  const parts = screen.getByTestId("quiz-v2-parts");
  expect(parts).toHaveTextContent("Not marked:");
  expect(parts).not.toHaveTextContent("✕");
});

it("lists no marks for a question with one part: its mark is the verdict", () => {
  // "✓ Answer" at the top of what Why? opens said what the banner had
  // just said.
  render(
    <FeedbackDetails
      result={result({
        feedback: {
          verdict: "correct",
          explanation: "",
          parts: [{ label: "Answer", correct: true, credit: 1 }],
        },
      })}
    />,
  );
  expect(screen.queryByTestId("quiz-v2-parts")).toBeNull();
});

it("keeps a lone part that carries the grader's note", () => {
  render(
    <FeedbackDetails
      result={result({
        outcome: "partial",
        feedback: {
          verdict: "partial",
          explanation: "",
          parts: [{ label: "Answer", correct: false, credit: 0.5, note: "Right idea, wrong unit." }],
        },
      })}
    />,
  );
  expect(screen.getByTestId("quiz-v2-parts")).toHaveTextContent("Right idea, wrong unit.");
});

// ── §5.4: couldn't check ────────────────────────────────────────────────────

const UNGRADED = result({
  outcome: "ungraded",
  feedback: {
    verdict: "ungraded",
    explanation: "Model answer: the rate levels off.",
    parts: [],
    unchecked_reason: "grader_timeout",
  },
  mastery: { moved: false, unmoved_reason: "We couldn't check this one, so it didn't count.", concepts: [] },
});

it("offers I got it and I missed it", () => {
  const onSelfAssess = vi.fn();
  render(<Feedback result={UNGRADED} onSelfAssess={onSelfAssess} />);
  fireEvent.click(screen.getByTestId("quiz-v2-missed-it"));
  expect(onSelfAssess).toHaveBeenCalledWith(false);
});

it("says the self-assessment does not change mastery", () => {
  // §5.4: it is never evidence. A student who thinks an honest "I missed
  // it" lowered their mastery will stop being honest.
  render(<Feedback result={UNGRADED} onSelfAssess={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-self-assess")).toHaveTextContent(
    "doesn't change what you've mastered",
  );
});

it("stops offering once the student has said", () => {
  render(<Feedback result={UNGRADED} onSelfAssess={vi.fn()} selfAssessed />);
  expect(screen.queryByTestId("quiz-v2-self-assess")).toBeNull();
});

it("offers self-assessment only when we could not check", () => {
  render(<Feedback result={result()} onSelfAssess={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-self-assess")).toBeNull();
});

it("does not say its own heading again as the first line under it", () => {
  // The server's remark for an unchecked answer IS the heading.
  render(
    <Feedback
      result={{
        ...UNGRADED,
        feedback: { ...UNGRADED.feedback, explanation: "We couldn't check this one. The rate levels off." },
      }}
      onSelfAssess={vi.fn()}
    />,
  );
  expect(screen.getByTestId("quiz-v2-verdict")).toHaveTextContent("We couldn't check this one");
  expect(screen.getByTestId("quiz-v2-explanation")).toHaveTextContent(/^The rate levels off\.$/);
});

it("draws no empty line when the heading was all the server had to say", () => {
  render(
    <Feedback
      result={{ ...UNGRADED, feedback: { ...UNGRADED.feedback, explanation: "We couldn't check this one." } }}
      onSelfAssess={vi.fn()}
    />,
  );
  expect(screen.queryByTestId("quiz-v2-explanation")).toBeNull();
});

it("says once in the verdict that a self-assessment is not mastery: under the buttons", () => {
  const ungraded = { ...UNGRADED, mastery: { moved: false, unmoved_reason: "ungraded", concepts: [] } };
  const { rerender } = render(<Feedback result={ungraded} onSelfAssess={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-self-assess")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-unmoved")).toBeNull();
  // Once they have said, the buttons go and nothing takes their place: the
  // reason is in what "Why?" opens.
  rerender(<Feedback result={ungraded} onSelfAssess={vi.fn()} selfAssessed />);
  expect(screen.queryByTestId("quiz-v2-unmoved")).toBeNull();
  render(<FeedbackDetails result={ungraded} />);
  expect(screen.getByTestId("quiz-v2-unmoved")).toHaveTextContent("doesn't count towards your mastery");
});

it("points at the model answer", () => {
  render(<Feedback result={UNGRADED} onSelfAssess={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-ungraded")).toHaveTextContent("model answer");
});

// ── §9.2: try again ─────────────────────────────────────────────────────────

it("offers Try again when the server says it may", () => {
  const onTryAgain = vi.fn();
  const onNext = vi.fn();
  render(
    <FeedbackCta
      result={result({ outcome: "wrong", can_try_again: true })}
      onTryAgain={onTryAgain}
      onNext={onNext}
    />,
  );
  fireEvent.click(screen.getByTestId("quiz-v2-try-again"));
  expect(onTryAgain).toHaveBeenCalled();
  // One key, never two (Quiz Simulation.dc.html:664): while a second
  // attempt is on offer there is no Continue to skip it with.
  expect(screen.queryByTestId("quiz-v2-next")).toBeNull();
});

it("does not offer it when the server says it may not", () => {
  render(<FeedbackCta result={result({ outcome: "wrong" })} onTryAgain={vi.fn()} onNext={vi.fn()} />);
  expect(screen.queryByTestId("quiz-v2-try-again")).toBeNull();
  expect(screen.getByTestId("quiz-v2-next")).toBeInTheDocument();
});

it("says which attempt it was on a first attempt that can be tried again", () => {
  render(<Feedback result={result({ outcome: "partial", can_try_again: true })} attemptLabel="Attempt 1 of 2" />);
  expect(screen.getByTestId("quiz-v2-verdict")).toHaveTextContent("Almost there");
  expect(screen.getByTestId("quiz-v2-attempt")).toHaveTextContent("Attempt 1 of 2");
});

it("withholds the key while Try again is still on offer", () => {
  // Showing the answer and then asking for a second attempt makes the
  // attempt a copying exercise, and the recheck it records meaningless.
  expect(revealsKey(result({ can_try_again: true }))).toBe(false);
  expect(revealsKey(result({ can_try_again: false }))).toBe(true);
});

// ── report ──────────────────────────────────────────────────────────────────

it("lets a student report the question from what Why? opens", () => {
  const onReport = vi.fn();
  render(<FeedbackDetails result={result()} onReport={onReport} />);
  fireEvent.click(screen.getByTestId("quiz-v2-report"));
  expect(onReport).toHaveBeenCalled();
});

it("moves on", () => {
  const onNext = vi.fn();
  render(<FeedbackCta result={result()} onNext={onNext} nextLabel="Finish" />);
  expect(screen.getByTestId("quiz-v2-next")).toHaveTextContent("Finish");
  fireEvent.click(screen.getByTestId("quiz-v2-next"));
  expect(onNext).toHaveBeenCalled();
});

// ── formatting ──────────────────────────────────────────────────────────────

it("shows mastery as whole percents, like the graph", () => {
  expect(percent(0.523)).toBe("52%");
  expect(percent(1)).toBe("100%");
  expect(percent(0)).toBe("0%");
});

// ── the verdict's look ──────────────────────────────────────────────────────

it("tints the verdict by outcome, in the house feedback colours", () => {
  // Right is `positive`, wrong `state-struggle`, partly `warn`: a soft tint
  // with a border, and never the colour alone (the badge and the words say
  // it too).
  expect(toneFor("correct")).toBe("border-positive/40 bg-positive/10");
  expect(toneFor("wrong")).toBe("border-state-struggle/40 bg-state-struggle/10");
  expect(toneFor("partial")).toBe("border-warn/40 bg-warn-soft");
});

it("says the verdict in an icon and words, at the app's type sizes", () => {
  render(<Feedback result={result({ outcome: "wrong" })} />);
  const banner = screen.getByTestId("quiz-v2-feedback");
  expect(banner.querySelector("[role=img]")).toHaveAccessibleName("Incorrect");
  const title = screen.getByTestId("quiz-v2-verdict");
  expect(title).toHaveClass("font-serif", "text-lg");
  expect(banner.innerHTML).not.toMatch(/text-\[\d+px\]/);
});

it("gives the verdict, the check-failed notice and the Why panel one inset", () => {
  expect(NOTICE).toBe("rounded-md border px-4 py-3");
  const { unmount } = render(<Feedback result={result()} />);
  expect(screen.getByTestId("quiz-v2-feedback")).toHaveClass(...NOTICE.split(" "));
  unmount();
  render(
    <>
      <CheckFailed />
      <FeedbackDetails result={result()} />
    </>,
  );
  expect(screen.getByTestId("quiz-v2-check-failed")).toHaveClass(...NOTICE.split(" "));
  expect(screen.getByTestId("quiz-v2-why-panel")).toHaveClass(...NOTICE.split(" "));
});

it("says a check did not arrive, and leaves the retry to Check itself", () => {
  // Check stands directly under the notice in the same bar: a second
  // "Try again" beside it was the same button twice.
  render(<CheckFailed />);
  const notice = screen.getByTestId("quiz-v2-check-failed");
  expect(notice).toHaveAttribute("role", "alert");
  expect(notice).toHaveTextContent("Your answer is saved");
  expect(notice.querySelector("button")).toBeNull();
});

it("calls the button Continue, as the handoff does", () => {
  render(<FeedbackCta result={result()} onNext={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-next")).toHaveTextContent("Continue");
});

it("keeps the banner to the verdict and the explanation", () => {
  // Handoff §6.1. The keys are the footer's and the marks are behind
  // "Why?": a banner that also held Continue, the part marks and the
  // mastery list was a card to read, not a verdict to see. The concept's
  // change is behind "Why?" too, and only there.
  render(
    <Feedback
      result={result({
        feedback: {
          verdict: "correct",
          explanation: "Because the enzyme denatures.",
          parts: [{ label: "Step 1", correct: true, credit: 1 }],
        },
      })}
    />,
  );
  const banner = screen.getByTestId("quiz-v2-feedback");
  expect(banner).toHaveTextContent("Nice work!");
  expect(banner).not.toHaveTextContent("Photosynthesis");
  expect(banner).not.toHaveTextContent("52%");
  expect(banner).toHaveTextContent("Because the enzyme denatures.");
  expect(banner.querySelector("button")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-parts")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-mastery")).toBeNull();
});

it("puts why the quiz asked beside the marks", () => {
  render(<FeedbackDetails result={result()} why={<p data-testid="why-slot">It is on your next exam.</p>} />);
  expect(screen.getByTestId("quiz-v2-why-panel")).toContainElement(screen.getByTestId("why-slot"));
});

it("says which attempt a retry is", () => {
  // A student offered a retry should know it is the only one before they
  // spend it.
  render(
    <Feedback
      result={result({ outcome: "wrong", can_try_again: true })}
      attemptLabel="Attempt 1 of 2"
    />,
  );
  expect(screen.getByTestId("quiz-v2-attempt")).toHaveTextContent("Attempt 1 of 2");
});

it("shows the misconception line", () => {
  // The handoff's "Easy to mix up: they line up before they split." The
  // verdict says what happened; this says why it was tempting, which is
  // the half that teaches.
  render(
    <Feedback
      result={result({
        outcome: "wrong",
        feedback: {
          verdict: "wrong",
          explanation: "They line up first.",
          parts: [],
          misconception: "Easy to mix up: they line up before they split.",
        },
      })}
    />,
  );
  expect(screen.getByTestId("quiz-v2-misconception")).toHaveTextContent("Easy to mix up");
});

it("says nothing when there is no misconception to name", () => {
  render(<Feedback result={result()} />);
  expect(screen.queryByTestId("quiz-v2-misconception")).toBeNull();
});

it("never prints the misconception's filing key as if it were a sentence", () => {
  // What the server really sends: the snake_case key the mistake is filed
  // under. It names the mistake to the system, not to the student.
  render(
    <Feedback
      result={result({
        outcome: "wrong",
        feedback: {
          verdict: "wrong",
          explanation: "They line up first.",
          parts: [],
          misconception: "confuses_meiosis_i_and_ii",
        },
      })}
    />,
  );
  expect(screen.queryByTestId("quiz-v2-misconception")).toBeNull();
  expect(screen.getByTestId("quiz-v2-feedback")).not.toHaveTextContent("confuses_meiosis_i_and_ii");
});

// ── the house button ────────────────────────────────────────────────────────

it("draws the way forward as the app's one primary button, whatever the verdict", () => {
  // The verdict is said by the banner directly above. The button is the
  // action bar's primary on every question, the same height as Check.
  const { unmount } = render(<FeedbackCta result={result()} onNext={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-next")).toHaveClass("btn", "btn--primary");
  expect(screen.getByTestId("quiz-v2-next").className).not.toMatch(/btn--(sm|lg|xl)/);
  unmount();
  render(<FeedbackCta result={result({ outcome: "wrong" })} onNext={vi.fn()} />);
  const wrong = screen.getByTestId("quiz-v2-next");
  expect(wrong).toHaveClass("btn", "btn--primary");
  expect(wrong.className).not.toMatch(/bg-state-struggle|bg-warn/);
  cleanup();
  render(
    <FeedbackCta result={result({ outcome: "wrong", can_try_again: true })} onTryAgain={vi.fn()} onNext={vi.fn()} />,
  );
  expect(screen.getByTestId("quiz-v2-try-again")).toHaveClass("btn", "btn--primary");
});

it("reports a problem through the app's link button", () => {
  const onReport = vi.fn();
  render(<FeedbackDetails result={result()} onReport={onReport} />);
  const report = screen.getByTestId("quiz-v2-report");
  expect(report).toHaveClass("btn", "btn--link");
  fireEvent.click(report);
  expect(onReport).toHaveBeenCalled();
});
