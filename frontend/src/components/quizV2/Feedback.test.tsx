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
 * - red for lost XP reads as punishment for ordinary forgetting;
 * - an honest "I missed it" that seemed to cost mastery teaches dishonesty;
 * - the answer shown beside a "Try again" button makes the retry a sham.
 */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import React from "react";
import { afterEach, expect, it, vi } from "vitest";

import {
  Feedback,
  FeedbackCta,
  FeedbackDetails,
  percent,
  revealsKey,
  toneFor,
  verdictLabel,
  xpLabel,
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
    xp: { delta: 118, total: 4200, enabled: true },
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

it("says why mastery did not move", () => {
  // An unexplained flat bar after a correct answer reads as the app being
  // broken or the student being cheated.
  //
  // `unmoved_reason` is a CODE on the wire (§8.2's exclusions, the list in
  // `services/quiz_v2/evidence.py`), not a sentence — this fixture used to
  // hand it prose, which is why nothing caught the card printing
  // `not_verified` under a green tick. The words come from
  // `lib/quizV2/unmoved`.
  render(
    <Feedback
      result={result({
        mastery: { moved: false, unmoved_reason: "reported", concepts: [] },
      })}
    />,
  );
  expect(screen.getByTestId("quiz-v2-unmoved")).toHaveTextContent(
    "doesn't count towards your mastery",
  );
});

it("prints no code when it has no words for one", () => {
  // A server newer than this build sends a reason this one has never
  // heard of. No message beats a leaked identifier on the screen.
  render(
    <Feedback
      result={result({
        mastery: { moved: false, unmoved_reason: "some_new_rule", concepts: [] },
      })}
    />,
  );
  expect(screen.queryByTestId("quiz-v2-unmoved")).toBeNull();
});

it("says nothing about unmoved mastery when it did move", () => {
  render(<Feedback result={result()} />);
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

// ── XP ──────────────────────────────────────────────────────────────────────

it("writes a gain and a loss the same way", () => {
  expect(xpLabel(118)).toBe("+118 XP");
  // A real minus sign: "-40" renders narrow and reads as a dash, and this
  // is the number students screenshot.
  expect(xpLabel(-40)).toBe("−40 XP");
  // §6.3: zero is "+0 XP", in grey — not "No XP change". Under mastery XP
  // a zero is a result, not an absence: the answer was graded and the
  // shown mastery came back where it started.
  expect(xpLabel(0)).toBe("+0 XP");
});

it("never shows lost XP as an alarm", () => {
  // §9.2: neutral grey, never red. XP tracks mastery, mastery decays, and a
  // student who sees red for ordinary forgetting learns to avoid the quiz.
  render(<Feedback result={result({ xp: { delta: -40, total: 100, enabled: true } })} />);
  const xp = screen.getByTestId("quiz-v2-xp");
  expect(xp).toHaveTextContent("−40 XP");
  expect(xp.className).not.toContain("err");
});

it("hides XP entirely when the flag is off", () => {
  // §9.4: absent, not shown as zero.
  render(<Feedback result={result({ xp: { delta: 0, total: 0, enabled: false } })} />);
  expect(screen.queryByTestId("quiz-v2-xp")).toBeNull();
});

// ── part marks ──────────────────────────────────────────────────────────────

it("marks each part and shows the answer for the wrong ones", () => {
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
  expect(screen.getByTestId("quiz-v2-parts")).toHaveTextContent("Answer: 9.8");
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
          parts: [{ label: "Step 1", correct: null, credit: 0 }],
        },
      })}
    />,
  );
  const parts = screen.getByTestId("quiz-v2-parts");
  expect(parts).toHaveTextContent("Not marked:");
  expect(parts).not.toHaveTextContent("✕");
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
  xp: { delta: 0, total: 100, enabled: true },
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

it("announces no XP on a first attempt that can be tried again", () => {
  // Handoff §6.1: "Attempt 1 wrong or partly right changes no XP." The
  // question's XP is announced once, with its final verdict.
  render(<Feedback result={result({ outcome: "partial", can_try_again: true })} attemptLabel="Attempt 1 of 2" />);
  expect(screen.getByTestId("quiz-v2-verdict")).toHaveTextContent("Almost there");
  expect(screen.getByTestId("quiz-v2-attempt")).toHaveTextContent("Attempt 1 of 2");
  expect(screen.queryByTestId("quiz-v2-xp")).toBeNull();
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

// ── the design handoff's banner (Quiz Shell.dc.html `FB`) ───────────────────

it("tints the banner by outcome, through the repo's own tokens", () => {
  // The handoff's hexes are already Sapling tokens: sap-100 is its #e1ecd7,
  // warn-soft its #f7e6d8, err-soft its #f5d8d3. Reaching the design's
  // palette through the repo's AA-checked pairs rather than new hex.
  expect(toneFor("correct")).toContain("bg-sap-100");
  expect(toneFor("partial")).toContain("bg-warn-soft");
  expect(toneFor("wrong")).toContain("bg-err-soft");
});

it("tinting the banner is not alarming about XP", () => {
  // §9.2 forbids red on the XP number. The banner's tone is the outcome's;
  // the number below it stays neutral.
  render(<Feedback result={result({ outcome: "wrong", xp: { delta: -5, total: 10, enabled: true } })} />);
  expect(screen.getByTestId("quiz-v2-xp").className).not.toContain("err");
});

it("calls the button Continue, as the handoff does", () => {
  render(<FeedbackCta result={result()} onNext={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-next")).toHaveTextContent("Continue");
});

it("keeps the banner to the verdict, the XP and the explanation", () => {
  // Handoff §6.1. The keys are the footer's and the marks are behind
  // "Why?": a banner that also held Continue, the part marks and the
  // mastery list was a card to read, not a verdict to see.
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
  expect(banner).toHaveTextContent("+118 XP");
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

// ── the house button ────────────────────────────────────────────────────────

it("draws the way forward with the app's button: primary when right, the verdict's colour when not", () => {
  // Continue after a right answer is the one filled button the app has.
  const { unmount } = render(<FeedbackCta result={result()} onNext={vi.fn()} />);
  expect(screen.getByTestId("quiz-v2-next")).toHaveClass("btn", "btn--primary", "btn--lg");
  unmount();
  // The house has no amber or coral button, and the colour is the verdict
  // the student has just read, so those two stay the quiz's own.
  render(<FeedbackCta result={result({ outcome: "wrong" })} onNext={vi.fn()} />);
  const wrong = screen.getByTestId("quiz-v2-next");
  expect(wrong).toHaveClass("btn", "bg-state-struggle");
  expect(wrong).not.toHaveClass("btn--primary");
});

it("reports a problem through the app's link button", () => {
  const onReport = vi.fn();
  render(<FeedbackDetails result={result()} onReport={onReport} />);
  const report = screen.getByTestId("quiz-v2-report");
  expect(report).toHaveClass("btn", "btn--link");
  fireEvent.click(report);
  expect(onReport).toHaveBeenCalled();
});
