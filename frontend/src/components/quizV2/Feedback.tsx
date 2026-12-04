"use client";

/**
 * The feedback card (Phase 3 step 10; spec §5.1, §5.4, §9.2).
 *
 * What a student sees the moment after they answer, which is the moment they
 * are most likely to learn something — and the moment they are most likely
 * to decide the quiz is unfair and stop trusting it.
 *
 * Four decisions shape all of it:
 *
 * **"Didn't count" is a rule, not a failure.** When mastery did not move the
 * card says why (§8.2). An unexplained flat bar after a correct answer reads
 * as the app being broken or the student being cheated; "this one was
 * reported, so it doesn't count towards mastery" reads as a rule, and rules
 * can be trusted.
 *
 * **Losing XP is never alarming.** §9.2: a negative change is neutral grey,
 * never red. XP tracks mastery, mastery decays, and a student who sees red
 * for ordinary forgetting learns to avoid the quiz.
 *
 * **"We couldn't check this" is honest and costs nothing** (§5.4). The
 * self-assessment is for the student's own score and calibration; it is
 * never evidence, so it moves neither mastery nor XP — and the card says so,
 * because a student who thinks their honest "I missed it" lowered their
 * mastery will stop being honest.
 *
 * **The key is shown with the feedback and not before** — except when Try
 * again is still on offer, where showing it would make the second attempt a
 * copying exercise (§9.2).
 */

import React from "react";

import { cn } from "@/lib/cn";
import type {
  QuizV2AnswerResult,
  QuizV2MasteryChange,
  QuizV2Outcome,
  QuizV2PartMark,
} from "@/lib/quizV2/types";

/**
 * §5.1's outcomes, in the design handoff's own words.
 *
 * "Nice work!" / "Almost there" / "Not quite" are the feedback banners from
 * `Quiz Shell.dc.html`, kept verbatim — the handoff's rule, and §0 gives the
 * simulation the last word on what a student reads. They are also simply
 * better than the labels they replaced: this card is read by someone who
 * has just got it wrong, and there is no information in a harsher word.
 */
const VERDICT: Record<QuizV2Outcome, string> = {
  correct: "Nice work!",
  partial: "Almost there",
  wrong: "Not quite",
  ungraded: "We couldn't check this one",
  skipped: "Skipped",
};

export function verdictLabel(outcome: QuizV2Outcome): string {
  return VERDICT[outcome] ?? VERDICT.wrong;
}

/**
 * The banner's tone, from the design handoff's `FB` table.
 *
 * Its hexes are already Sapling tokens — `sap-100` is the handoff's
 * #e1ecd7, `warn-soft` its #f7e6d8, `err-soft` its #f5d8d3 — so this is the
 * design's palette reached through the repo's own AA-checked pairs rather
 * than through new hex (`frontend/CLAUDE.md`).
 *
 * Tinting the BANNER by outcome is not the same as alarming about XP: §9.2
 * forbids red on the XP number, which stays neutral grey below.
 */
const TONE: Record<QuizV2Outcome, string> = {
  correct: "bg-sap-100 text-sap-800",
  partial: "bg-warn-soft text-warn",
  wrong: "bg-err-soft text-err",
  ungraded: "bg-bg-subtle text-text",
  skipped: "bg-bg-subtle text-text-muted",
};

export function toneFor(outcome: QuizV2Outcome): string {
  return TONE[outcome] ?? TONE.wrong;
}

/** Percent, as the meters and the graph show it (§9.4). */
export function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

/**
 * The XP line (§9.2): "+118 XP" or "−40 XP".
 *
 * A real minus sign, not a hyphen: "-40" renders narrow and reads as a
 * dash, and this number is the one students screenshot.
 */
export function xpLabel(delta: number): string {
  if (delta === 0) return "No XP change";
  return delta > 0 ? `+${delta} XP` : `−${Math.abs(delta)} XP`;
}

function MasteryLine({ change }: { change: QuizV2MasteryChange }) {
  const rose = change.after > change.before;
  const same = change.after === change.before;
  return (
    <li className="flex items-center gap-2 text-md" data-testid={`quiz-v2-mastery-${change.concept_id}`}>
      <span className="text-text">{change.name}</span>
      <span className="text-text-muted">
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

function PartMarks({ parts }: { parts: QuizV2PartMark[] }) {
  if (parts.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1" data-testid="quiz-v2-parts">
      {parts.map((part, i) => (
        <li key={i} className="flex items-baseline gap-2 text-md">
          <span
            aria-hidden="true"
            className={cn(
              "w-3",
              part.correct === true
                ? "text-accent"
                : part.correct === false
                  ? "text-err"
                  : "text-text-muted",
            )}
          >
            {/* Tri-state: `null` is "the grader did not decide", which is
                not the same as "no" and must not be drawn as a cross. */}
            {part.correct === true ? "✓" : part.correct === false ? "✕" : "–"}
          </span>
          <span className="text-text">
            <span className="sr-only">
              {part.correct === true
                ? "Correct: "
                : part.correct === false
                  ? "Incorrect: "
                  : "Not marked: "}
            </span>
            {part.label}
          </span>
          {part.expected && part.correct === false && (
            <span className="text-text-muted">Answer: {part.expected}</span>
          )}
          {part.note && <span className="text-text-muted">{part.note}</span>}
        </li>
      ))}
    </ul>
  );
}

export interface FeedbackProps {
  result: QuizV2AnswerResult;
  /** §9.2: offered once, after a wrong main-round answer. */
  onTryAgain?: () => void;
  /** §5.4: only on `ungraded`. */
  onSelfAssess?: (gotIt: boolean) => void;
  onReport?: () => void;
  onNext?: () => void;
  /** True once the student has self-assessed, so the buttons stop offering. */
  selfAssessed?: boolean;
  /** The CTA. "Continue" by default, per the handoff's `FB.cta`. */
  nextLabel?: string;
  /** "Attempt 1 of 2", while a retry is still on offer. */
  attemptLabel?: string;
}

export function Feedback({
  result,
  onTryAgain,
  onSelfAssess,
  onReport,
  onNext,
  selfAssessed = false,
  nextLabel = "Continue",
  attemptLabel,
}: FeedbackProps) {
  const { outcome, feedback, mastery, xp } = result;
  const ungraded = outcome === "ungraded";
  const tryAgain = result.can_try_again && onTryAgain;

  return (
    <section
      className="flex flex-col gap-3 rounded-md border border-border bg-bg-panel p-4"
      // The result is new content arriving after an action, so it is
      // announced. `polite` rather than `assertive`: a student reading the
      // question should not be cut off mid-sentence.
      aria-live="polite"
      data-testid="quiz-v2-feedback"
      data-outcome={outcome}
    >
      <div className={cn("-m-4 mb-0 flex items-baseline gap-2 rounded-t-md p-4", toneFor(outcome))}>
        <h2 className="text-lg font-medium" data-testid="quiz-v2-verdict">
          {verdictLabel(outcome)}
        </h2>
        {/* "Attempt 1 of 2" (handoff). A student offered a retry should know
            it is the only one before they spend it. */}
        {attemptLabel && (
          <span className="text-xs" data-testid="quiz-v2-attempt">
            {attemptLabel}
          </span>
        )}
      </div>

      {ungraded && (
        <p className="text-md text-text" data-testid="quiz-v2-ungraded">
          Compare your answer with the model answer below.
        </p>
      )}

      {feedback.explanation && (
        <p className="text-md leading-6 text-text" data-testid="quiz-v2-explanation">
          {feedback.explanation}
        </p>
      )}

      <PartMarks parts={feedback.parts} />

      {/* §5.4: I got it / I missed it. For the student's own score and
          calibration — never evidence, which the card says plainly so an
          honest "I missed it" never feels like a punishment. */}
      {ungraded && onSelfAssess && !selfAssessed && (
        <div className="flex flex-col gap-1.5" data-testid="quiz-v2-self-assess">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => onSelfAssess(true)}
              className="rounded-sm border border-border px-3 py-1.5 text-md text-text hover:bg-bg-subtle"
              data-testid="quiz-v2-got-it"
            >
              I got it
            </button>
            <button
              type="button"
              onClick={() => onSelfAssess(false)}
              className="rounded-sm border border-border px-3 py-1.5 text-md text-text hover:bg-bg-subtle"
              data-testid="quiz-v2-missed-it"
            >
              I missed it
            </button>
          </div>
          <p className="text-xs text-text-muted">
            This is for your score only — it doesn&apos;t change what you&apos;ve mastered.
          </p>
        </div>
      )}

      {/* The meters. A concept that did not move says WHY (§8.2). */}
      {mastery.concepts.length > 0 && (
        <ul className="flex flex-col gap-1" data-testid="quiz-v2-mastery">
          {mastery.concepts.map((change) => (
            <MasteryLine key={change.concept_id} change={change} />
          ))}
        </ul>
      )}
      {!mastery.moved && mastery.unmoved_reason && (
        <p className="text-md text-text-muted" data-testid="quiz-v2-unmoved">
          {mastery.unmoved_reason}
        </p>
      )}

      {/* §9.4: hidden entirely when the flag is off — absent, not zero. */}
      {xp.enabled && (
        <p
          // Never red. XP tracks mastery, mastery decays, and a student who
          // sees red for ordinary forgetting learns to avoid the quiz.
          className="text-md text-text-muted"
          data-testid="quiz-v2-xp"
        >
          {xpLabel(xp.delta)}
        </p>
      )}

      {/* §5.5: the misconception, in the handoff's own shape ("Easy to mix
          up: they line up before they split."). It is the line that teaches
          — the verdict says what happened, this says why it is tempting. */}
      {feedback.misconception && (
        <p className="text-md text-text-muted" data-testid="quiz-v2-misconception">
          {feedback.misconception}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2 pt-1">
        {tryAgain && (
          <button
            type="button"
            onClick={onTryAgain}
            className="rounded-sm border border-accent px-3 py-1.5 text-md text-text hover:bg-accent/10"
            data-testid="quiz-v2-try-again"
          >
            Try again
          </button>
        )}
        {onNext && (
          <button
            type="button"
            onClick={onNext}
            className="rounded-sm bg-accent px-3 py-1.5 text-md text-bg hover:opacity-90"
            data-testid="quiz-v2-next"
          >
            {nextLabel}
          </button>
        )}
        {onReport && (
          <button
            type="button"
            onClick={onReport}
            className="ml-auto text-xs text-text-muted underline"
            data-testid="quiz-v2-report"
          >
            Report a problem
          </button>
        )}
      </div>
    </section>
  );
}

/**
 * §9.2: may the key be shown on the question yet?
 *
 * Not while Try again is still on offer — showing the answer and then
 * asking for a second attempt makes the attempt a copying exercise, and the
 * recheck it records would be meaningless.
 */
export function revealsKey(result: QuizV2AnswerResult): boolean {
  return !result.can_try_again;
}
