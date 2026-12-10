"use client";

/**
 * Feedback on an answer (spec §5.1, §5.4, §9.2): the verdict, the way
 * forward, and what "Why?" opens.
 *
 * What a student sees the moment after they answer, which is the moment they
 * are most likely to learn something, and the moment they are most likely
 * to decide the quiz is unfair and stop trusting it.
 *
 * Three decisions shape all of it:
 *
 * **"Didn't count" is a rule, not a failure.** When mastery did not move,
 * "Why?" says why (§8.2), beside the mastery lines it explains. An
 * unexplained flat bar after a correct answer reads as the app being broken;
 * "this one was reported, so it doesn't count towards mastery" reads as a
 * rule, and rules can be trusted. It is said there and not in the verdict:
 * a line that stands under every answer is one nobody reads.
 *
 * **"We couldn't check this" is honest and costs nothing** (§5.4). The
 * self-assessment is for the student's own score and calibration; it is
 * never evidence, so it moves no mastery, and the verdict says so.
 *
 * **The key is shown with the feedback and not before**, except when Try
 * again is still on offer, where showing it would make the second attempt a
 * copying exercise (§9.2). The renderer reveals it in place, on the answer,
 * so nothing here prints it a second time.
 *
 * The verdict, the check-failed notice and the "Why?" panel share one box
 * (`NOTICE`), in the house feedback colours: a soft tint, a border, and an
 * icon beside the words, never the colour alone.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import { unmovedCopy } from "@/lib/quizV2/unmoved";

import { Raised, VerdictBadge, quizStyles as s } from "./kit";
import type {
  QuizV2AnswerResult,
  QuizV2MasteryChange,
  QuizV2Outcome,
  QuizV2PartMark,
} from "@/lib/quizV2/types";

/** The one box the verdict, the check-failed notice and "Why?" are drawn in. */
export const NOTICE = "rounded-md border px-4 py-3";

/**
 * §5.1's outcomes, in the words a student reads.
 *
 * These are the attempt-1 words (handoff §6.2 rows 1-3). Attempt 2 and the
 * retry round reuse the outcome but change the word: see `verdictLabel`.
 */
const VERDICT: Record<QuizV2Outcome, string> = {
  correct: "Nice work!",
  partial: "Almost there",
  wrong: "Not quite",
  ungraded: "We couldn't check this one",
  skipped: "Skipped",
};

/**
 * §6.2's full six-row table. The outcome alone only carries rows 1-3
 * (attempt 1); rows 4-6 need to know the attempt and the round too, so the
 * second argument is optional and defaults to "attempt 1, main round".
 */
export function verdictLabel(
  outcome: QuizV2Outcome,
  attemptInfo: { attempt?: number; retry?: boolean } = {},
): string {
  const { attempt = 1, retry = false } = attemptInfo;
  if (outcome === "correct") {
    if (retry) return "Fixed it"; // Retry round correct.
    if (attempt >= 2) return "Got it"; // Attempt 2 correct.
    return VERDICT.correct; // Attempt 1 correct.
  }
  if (outcome === "partial" || outcome === "wrong") {
    // Attempt 2 partly/wrong: the key is revealed, so the verdict says so
    // rather than repeating "Almost there"/"Not quite", which promised
    // another try that is no longer on offer.
    if (attempt >= 2) return "Here's the right answer";
  }
  return VERDICT[outcome] ?? VERDICT.wrong;
}

/**
 * The verdict's tint and border, in the house feedback colours: right is
 * `positive`, wrong `state-struggle`, partly `warn`. The two outcomes that
 * are not a judgement on the answer take the app's info and neutral tones.
 */
const TONE: Record<QuizV2Outcome, string> = {
  correct: "border-positive/40 bg-positive/10",
  partial: "border-warn/40 bg-warn-soft",
  wrong: "border-state-struggle/40 bg-state-struggle/10",
  ungraded: "border-info/40 bg-info-soft",
  skipped: "border-border bg-bg-subtle",
};

/** The verdict badge beside the words, or none for the two outcomes that
 *  are not a judgement on the answer. */
const BADGE: Partial<Record<QuizV2Outcome, "correct" | "wrong" | "partial">> = {
  correct: "correct",
  partial: "partial",
  wrong: "wrong",
};

export function toneFor(outcome: QuizV2Outcome): string {
  return TONE[outcome] ?? TONE.wrong;
}

/** Percent, as the meters and the graph show it (§9.4). */
export function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function MasteryLine({ change }: { change: QuizV2MasteryChange }) {
  const rose = change.after > change.before;
  const same = change.after === change.before;
  return (
    <li className="flex items-center gap-2 text-md" data-testid={`quiz-v2-mastery-${change.concept_id}`}>
      <span className="text-text">{change.name}</span>
      <span className="text-text-muted tabular-nums">
        {percent(change.before)}
        {!same && (
          <>
            {" → "}
            <span className={rose ? "text-text" : "text-text-muted"}>{percent(change.after)}</span>
          </>
        )}
      </span>
    </li>
  );
}

/** A part's mark, in a word a screen reader says and a glyph a reader sees. */
const MARK = {
  right: { glyph: "✓", word: "Correct: ", className: "text-positive" },
  wrong: { glyph: "✕", word: "Incorrect: ", className: "text-state-struggle" },
  // Tri-state: `null` is "the grader did not decide", which is not the same
  // as "no" and must not be drawn as a cross.
  open: { glyph: "–", word: "Not marked: ", className: "text-text-muted" },
} as const;

/**
 * Which parts were right, and the grader's note on each.
 *
 * It does NOT print the expected answer: the renderer reveals the correct
 * answer in place, on the part itself, and saying it again here was the
 * same fact twice on one screen.
 *
 * A question with one part has nothing to list: its one mark ("✓ Answer")
 * is the verdict over again. It is kept only when the grader left a note on
 * it, which is said nowhere else.
 */
function PartMarks({ parts }: { parts: QuizV2PartMark[] }) {
  if (parts.length === 0) return null;
  if (parts.length === 1 && !parts[0].note) return null;
  return (
    <ul className="m-0 flex list-none flex-col gap-1 p-0" data-testid="quiz-v2-parts">
      {parts.map((part, i) => {
        const mark = part.correct === true ? MARK.right : part.correct === false ? MARK.wrong : MARK.open;
        return (
          <li key={i} className="flex items-baseline gap-2 text-md">
            <span aria-hidden="true" className={cn("w-3", mark.className)}>
              {mark.glyph}
            </span>
            <span className="text-text">
              <span className="sr-only">{mark.word}</span>
              {part.label}
            </span>
            {part.note && <span className="text-text-muted">{part.note}</span>}
          </li>
        );
      })}
    </ul>
  );
}

export interface FeedbackProps {
  result: QuizV2AnswerResult;
  /** §5.4: only on `ungraded`. */
  onSelfAssess?: (gotIt: boolean) => void;
  /** True once the student has self-assessed, so the buttons stop offering. */
  selfAssessed?: boolean;
  /** "Attempt 1 of 2", while a retry is still on offer. */
  attemptLabel?: string;
  /** §6.2: 1 or 2. Defaults to 1, so a caller that does not pass it keeps
   *  the attempt-1 wording rather than silently jumping to the attempt-2
   *  words. */
  attemptNumber?: number;
  /** §6.2: true in the retry round, where a correct answer reads "Fixed
   *  it" rather than "Nice work!". Defaults to false. */
  isRetry?: boolean;
  className?: string;
}

const LINE = "m-0 text-base leading-normal text-pretty text-text-dim";
const QUIET = "m-0 text-md text-text-muted";

/**
 * The verdict: the word, the explanation, and nothing longer.
 *
 * It stands directly above Continue in the sticky bar, so it is on screen
 * however long the question is. The two keys are in the row under it
 * (`FeedbackCta`) and everything longer is behind "Why?"
 * (`FeedbackDetails`), so the verdict can be read in one look.
 *
 * Two short lines stay here, because each is something a student must
 * not have to go looking for: the misconception (§5.5), and the
 * self-assessment an ungraded answer is waiting on (§5.4). Why mastery did
 * not move (§8.2) is in "Why?", with the mastery lines.
 */
export function Feedback({
  result,
  onSelfAssess,
  selfAssessed = false,
  attemptLabel,
  attemptNumber = 1,
  isRetry = false,
  className,
}: FeedbackProps) {
  const { outcome, feedback } = result;
  const ungraded = outcome === "ungraded";
  // §6.2's attempt-1 partly/wrong body is a fixed sentence, not the
  // per-question explanation: showing the answer's own explanation here
  // would leak the key while Try again is still on offer (§9.2).
  const attempt1Retryable =
    result.can_try_again && (outcome === "partial" || outcome === "wrong");
  const explanation = attempt1Retryable
    ? "Not quite yet. Take another look, use a hint if you need one, and try once more."
    : withoutHeading(feedback.explanation, verdictLabel(outcome, { attempt: attemptNumber, retry: isRetry }));
  const mixUp = mixUpSentence(feedback.misconception);

  return (
    <section
      className={cn("flex items-start gap-3", NOTICE, toneFor(outcome), s.fade, className)}
      // The result is new content arriving after an action, so it is
      // announced. `polite` rather than `assertive`: a student reading the
      // question should not be cut off mid-sentence.
      aria-live="polite"
      role="status"
      data-testid="quiz-v2-feedback"
      data-outcome={outcome}
    >
      {/* An icon AND the word: the colour is never the only signal. */}
      {BADGE[outcome] ? (
        <VerdictBadge verdict={BADGE[outcome]!} size={20} className="mt-0.5" />
      ) : (
        ungraded && (
          <span className="mt-0.5 shrink-0 text-info">
            <Icon name="art-alert" size={18} />
          </span>
        )
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
          <h3 className="m-0 font-serif text-lg font-semibold text-text" data-testid="quiz-v2-verdict">
            {verdictLabel(outcome, { attempt: attemptNumber, retry: isRetry })}
          </h3>
          {/* "Attempt 1 of 2". A student offered a retry should know it is
              the only one before they spend it. */}
          {attemptLabel && (
            <span className="text-sm text-text-muted" data-testid="quiz-v2-attempt">
              {attemptLabel}
            </span>
          )}
        </div>

        {ungraded && (
          <p className={LINE} data-testid="quiz-v2-ungraded">
            Compare your answer with the model answer.
          </p>
        )}

        {explanation && (
          <p className={LINE} data-testid="quiz-v2-explanation">
            {explanation}
          </p>
        )}

        {/* §5.4: I got it / I missed it. For the student's own score and
            calibration, never evidence, which the line under it says
            plainly so an honest "I missed it" never feels like a
            punishment. */}
        {ungraded && onSelfAssess && !selfAssessed && (
          <div className="flex flex-col gap-1.5 pt-1" data-testid="quiz-v2-self-assess">
            <div className="flex gap-2">
              <Raised size="sm" onClick={() => onSelfAssess(true)} data-testid="quiz-v2-got-it">
                I got it
              </Raised>
              <Raised size="sm" onClick={() => onSelfAssess(false)} data-testid="quiz-v2-missed-it">
                I missed it
              </Raised>
            </div>
            <p className="m-0 text-xs text-text-muted">
              This is for your score only. It doesn&apos;t change what you&apos;ve mastered.
            </p>
          </div>
        )}

        {/* §5.5: the misconception ("Easy to mix up: they line up before
            they split."). It is the line that teaches: the verdict says
            what happened, this says why it is tempting. */}
        {mixUp && (
          <p className={QUIET} data-testid="quiz-v2-misconception">
            {mixUp}
          </p>
        )}
      </div>
    </section>
  );
}

/**
 * The explanation without the card's own heading at its front.
 *
 * The server's remark for an answer it could not check is "We couldn't
 * check this one.", which is the heading word for word, so the card read
 * the same sentence twice, one under the other.
 */
export function withoutHeading(explanation: string | null | undefined, heading: string): string {
  const text = (explanation ?? "").trim();
  const said = heading.trim().replace(/[.!]+$/, "").toLowerCase();
  if (!said || !text.toLowerCase().startsWith(said)) return text;
  return text.slice(said.length).replace(/^[.!]*\s*/, "");
}

/**
 * The misconception as something to read, or nothing.
 *
 * The server files a misconception under a snake_case KEY
 * (`confuses_meiosis_i_and_ii`: the writer is told to write one, because it
 * is an identifier), and that key is what `feedback.misconception` carries.
 * A key is not a sentence, so it is never printed under the verdict; only
 * prose is.
 */
export function mixUpSentence(value: string | null | undefined): string | null {
  const text = (value ?? "").trim();
  return /\s/.test(text) ? text : null;
}

/**
 * "Couldn't check this answer."
 *
 * In the verdict's own place, because it stands in for one: the student
 * pressed Check and is owed either a verdict or a reason there is none.
 * `alert`, not `status`: nothing else on the screen changed, and the next
 * thing they do depends on knowing it. Check is still there, directly under
 * it, and is the way to try again, so this carries no second button; the
 * request has its own client_request_id, so a second try cannot count
 * twice.
 */
export function CheckFailed({ className }: { className?: string }) {
  return (
    <div
      role="alert"
      className={cn("flex items-center gap-3 border-err/30 bg-err-soft", NOTICE, s.fade, className)}
      data-testid="quiz-v2-check-failed"
    >
      <span className="shrink-0 text-err">
        <Icon name="art-alert" size={18} />
      </span>
      <span className="flex-1 text-base font-medium text-text">
        Couldn&apos;t check this answer. Your answer is saved. Press Check to try again.
      </span>
    </div>
  );
}

export interface FeedbackCtaProps {
  result: QuizV2AnswerResult;
  /** §9.2: offered once, after a wrong main-round answer. */
  onTryAgain?: () => void;
  onNext?: () => void;
  /** "Continue" by default. */
  nextLabel?: string;
}

/**
 * The way forward, where Check was: last in the row.
 *
 * One key, never two: while a second attempt is on offer it is "Try
 * again", otherwise "Continue". Always the house primary: the verdict above
 * it carries the colour, and the app has one filled button.
 */
export function FeedbackCta({ result, onTryAgain, onNext, nextLabel = "Continue" }: FeedbackCtaProps) {
  const again = Boolean(result.can_try_again && onTryAgain);
  const act = again ? onTryAgain : onNext;
  if (!act) return null;
  return (
    <Raised
      tone="accent"
      fill="solid"
      onClick={act}
      // Check's own width: it stands exactly where Check stood, so the row
      // does not reflow under the student's cursor at the moment they are
      // told how they did.
      className="min-w-24"
      data-testid={again ? "quiz-v2-try-again" : "quiz-v2-next"}
    >
      {again ? "Try again" : nextLabel}
    </Raised>
  );
}

export interface FeedbackDetailsProps {
  result: QuizV2AnswerResult;
  /** §16.5: why the quiz asked this one. */
  why?: React.ReactNode;
  onReport?: () => void;
  /** The panel's own element, so the screen can bring it into view. */
  panelRef?: React.Ref<HTMLElement>;
}

/**
 * What "Why?" opens: the longer account, under the question.
 *
 * Which parts were right and the grader's note on each, what each concept's
 * mastery did (or why it did nothing), and why the quiz chose the question.
 * All of it is detail a student opens on purpose, which is why it is here
 * and not in the verdict.
 */
export function FeedbackDetails({ result, why, onReport, panelRef }: FeedbackDetailsProps) {
  const { feedback, mastery } = result;
  const unmoved = mastery.moved ? null : unmovedCopy(mastery.unmoved_reason);
  return (
    <section
      ref={panelRef}
      aria-label="Why"
      className={cn("flex flex-col gap-3 border-border bg-bg-panel", NOTICE, s.up)}
      data-testid="quiz-v2-why-panel"
    >
      <PartMarks parts={feedback.parts} />

      {/* The meters, one line per concept the answer touched. */}
      {mastery.concepts.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-1 p-0" data-testid="quiz-v2-mastery">
          {mastery.concepts.map((change) => (
            <MasteryLine key={change.concept_id} change={change} />
          ))}
        </ul>
      )}

      {/* A concept that did not move says WHY (§8.2), once, where its
          mastery is shown: an unexplained flat bar after a right answer
          reads as the app being broken. */}
      {unmoved && (
        <p className={QUIET} data-testid="quiz-v2-unmoved">
          {unmoved}
        </p>
      )}

      {why}

      {onReport && (
        <Button variant="link" onClick={onReport} className="self-start" data-testid="quiz-v2-report">
          Report a problem
        </Button>
      )}
    </section>
  );
}

/**
 * §9.2: may the key be shown on the question yet?
 *
 * Not while Try again is still on offer: showing the answer and then
 * asking for a second attempt makes the attempt a copying exercise, and the
 * recheck it records would be meaningless.
 */
export function revealsKey(result: QuizV2AnswerResult): boolean {
  return !result.can_try_again;
}
