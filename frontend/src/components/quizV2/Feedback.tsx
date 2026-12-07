"use client";

/**
 * Feedback on an answer (Phase 3 step 10; spec §5.1, §5.4, §9.2): the
 * verdict banner, the footer's way forward, and what "Why?" opens.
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
import { unmovedCopy } from "@/lib/quizV2/unmoved";

import { QuizArt, Raised, VerdictBadge, quizStyles as s } from "./kit";
import type {
  QuizV2AnswerResult,
  QuizV2Mastery,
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
 *
 * These are the attempt-1 words (handoff §6.2 rows 1-3). Attempt 2 and the
 * retry round reuse the outcome but change the word — see `verdictLabel`.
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
 * second argument is optional and defaults to "attempt 1, main round" —
 * exactly today's behaviour for a caller that does not pass it.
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
    // Attempt 2 partly/wrong: the key is revealed, so the banner says so
    // rather than repeating "Almost there"/"Not quite", which promised
    // another try that is no longer on offer.
    if (attempt >= 2) return "Here's the right answer";
  }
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
  correct: "bg-sap-100 text-accent-ink",
  partial: "bg-warn-soft text-warn-ink",
  wrong: "bg-err-soft text-err-ink",
  ungraded: "bg-info-soft text-info",
  skipped: "bg-bg-subtle text-text-muted",
};

/** The verdict badge that lands on the banner, or none for the two
 *  outcomes that are not a judgement on the answer. */
const BADGE: Partial<Record<QuizV2Outcome, "correct" | "wrong" | "partial">> = {
  correct: "correct",
  partial: "partial",
  wrong: "wrong",
};

/** The CTA's fill: the colour the student has just read is the colour of
 *  the way forward (the handoff's "coloured Continue"). */
const CTA_TONE: Record<QuizV2Outcome, "accent" | "warn" | "err"> = {
  correct: "accent",
  partial: "warn",
  wrong: "err",
  ungraded: "accent",
  skipped: "accent",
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
 *
 * Zero is "+0 XP", in the same grey as a loss — not "No XP change". §6.3
 * is explicit that a zero still counts and still shows, and the reason is
 * that under mastery XP a zero is a RESULT, not an absence: the student
 * answered, the graph was updated, and the shown mastery came back where
 * it was. "No XP change" reads as "nothing happened here", which is the
 * one thing it does not mean.
 */
export function xpLabel(delta: number): string {
  return delta >= 0 ? `+${delta} XP` : `−${Math.abs(delta)} XP`;
}

/** §9.2/§6.3: a gain is green, a loss or no change is neutral grey — NEVER
 *  red, even inside a "wrong"-toned banner. XP tracks mastery and mastery
 *  decays, so red on an ordinary loss reads as punishment. */
function xpTone(delta: number): string {
  return delta > 0 ? "text-positive" : "text-text-muted";
}

/**
 * §6.3's banner line: "+118 XP · Photosynthesis 52% → 64%" — the XP change
 * and the concept it moved, in one sentence. Only the first concept: the
 * design's own example never shows more than one, and a multi-concept
 * answer still has the full per-concept list below for the rest.
 */
function xpTail(mastery: QuizV2Mastery): string {
  const change = mastery.concepts[0];
  if (!change) return "";
  const same = change.after === change.before;
  return same
    ? ` · ${change.name} ${percent(change.before)}`
    : ` · ${change.name} ${percent(change.before)} → ${percent(change.after)}`;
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
  /** §5.4: only on `ungraded`. */
  onSelfAssess?: (gotIt: boolean) => void;
  /** True once the student has self-assessed, so the buttons stop offering. */
  selfAssessed?: boolean;
  /** "Attempt 1 of 2", while a retry is still on offer. */
  attemptLabel?: string;
  /** §6.2: 1 or 2. Defaults to 1, so a caller that does not pass it keeps
   *  today's attempt-1 wording ("Nice work!"/"Almost there"/"Not quite")
   *  rather than silently jumping to the attempt-2 words. */
  attemptNumber?: number;
  /** §6.2: true in the retry round, where a correct answer reads "Fixed
   *  it" rather than "Nice work!". Defaults to false. */
  isRetry?: boolean;
  className?: string;
}

/**
 * The verdict banner (`Quiz Simulation.dc.html`:613-627; handoff §6.1:
 * "The banner shows the verdict label, the XP change, and the
 * explanation").
 *
 * Those three things and nothing else, in a row of its own between the
 * question and the footer. It used to be a card in the question column
 * that also carried Continue, Try again, the per-part marks, the mastery
 * list and the report link; the simulation puts the two keys in the
 * footer (`FeedbackCta`) and everything longer behind "Why?"
 * (`FeedbackDetails`), so the verdict can be read in one look.
 *
 * Three lines the simulation does not draw stay here, because each is
 * something a student must not have to go looking for: why mastery did
 * not move (§8.2), the misconception (§5.5), and the self-assessment an
 * ungraded answer is waiting on (§5.4).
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
  const { outcome, feedback, mastery, xp } = result;
  const ungraded = outcome === "ungraded";
  // §6.2's attempt-1 partly/wrong body is a fixed sentence, not the
  // per-question explanation — showing the answer's own explanation here
  // would leak the key while Try again is still on offer (§9.2).
  const attempt1Retryable =
    result.can_try_again && (outcome === "partial" || outcome === "wrong");

  return (
    <section
      className={cn("flex items-start gap-4 rounded-lg px-6 py-5", toneFor(outcome), s.up, className)}
      // The result is new content arriving after an action, so it is
      // announced. `polite` rather than `assertive`: a student reading the
      // question should not be cut off mid-sentence.
      aria-live="polite"
      role="status"
      data-testid="quiz-v2-feedback"
      data-outcome={outcome}
    >
      {/* The badge lands with a slight overshoot, a beat after the banner
          arrives — the verdict is the thing to read first. */}
      {BADGE[outcome] && <VerdictBadge verdict={BADGE[outcome]!} size={34} />}
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-baseline gap-3">
          {/* 24px/600 (measured 1:1 off the prototype; the token scale's
              text-2xl/22 undershoots and text-3xl/26 overshoots it). */}
          <h2 className="font-serif text-[24px] font-semibold" data-testid="quiz-v2-verdict">
            {verdictLabel(outcome, { attempt: attemptNumber, retry: isRetry })}
          </h2>
          {/* §9.4: hidden entirely when the flag is off — absent, not zero.
              Beside the verdict: what it cost or earned is part of the same
              sentence. §6.3: green for a gain, neutral grey for a loss or
              zero — NEVER the banner's own red, even on a "wrong" card, and
              the "· Concept 52% → 64%" tail names what moved. */}
          {/* Not on a first attempt that can be tried again: that is not
              the question's verdict yet, and its XP is announced once,
              with the final one (handoff §6.1). */}
          {xp.enabled && !attempt1Retryable && (
            <span
              className={cn("text-[15px] font-bold tracking-[-0.02em]", xpTone(xp.delta))}
              data-testid="quiz-v2-xp"
            >
              {xpLabel(xp.delta)}
              {xpTail(mastery)}
            </span>
          )}
          {/* "Attempt 1 of 2" (handoff). A student offered a retry should
              know it is the only one before they spend it. */}
          {attemptLabel && (
            <span className="text-[15px] font-bold tracking-[-0.02em]" data-testid="quiz-v2-attempt">
              {attemptLabel}
            </span>
          )}
        </div>

        {/* 16px/1.5, rgb(63,59,49) (:624) — text-lg is the token scale's
            16px, text-ink-600 its exact body colour. */}
        {ungraded && (
          <p className="text-lg leading-normal text-ink-600" data-testid="quiz-v2-ungraded">
            Compare your answer with the model answer below.
          </p>
        )}

        {attempt1Retryable ? (
          // §6.2's fixed attempt-1 partly/wrong sentence — not the answer's
          // own explanation, which would reveal the key before the retry.
          <p className="text-lg leading-normal text-pretty text-ink-600" data-testid="quiz-v2-explanation">
            Not quite yet. Take another look, use a hint if you need one, and try once more.
          </p>
        ) : (
          feedback.explanation && (
            <p className="text-lg leading-normal text-pretty text-ink-600" data-testid="quiz-v2-explanation">
              {feedback.explanation}
            </p>
          )
        )}

        {/* §5.4: I got it / I missed it. For the student's own score and
            calibration — never evidence, which the card says plainly so an
            honest "I missed it" never feels like a punishment. */}
        {ungraded && onSelfAssess && !selfAssessed && (
          <div className="flex flex-col gap-1.5" data-testid="quiz-v2-self-assess">
            <div className="flex gap-3">
              <Raised size="sm" onClick={() => onSelfAssess(true)} data-testid="quiz-v2-got-it">
                I got it
              </Raised>
              <Raised size="sm" onClick={() => onSelfAssess(false)} data-testid="quiz-v2-missed-it">
                I missed it
              </Raised>
            </div>
            <p className="text-xs opacity-70">
              This is for your score only — it doesn&apos;t change what you&apos;ve mastered.
            </p>
          </div>
        )}

        {/* A concept that did not move says WHY (§8.2), here and not behind
            "Why?": an unexplained flat bar after a right answer reads as
            the app being broken. */}
        {!mastery.moved && unmovedCopy(mastery.unmoved_reason) && (
          <p className="text-md text-text-muted" data-testid="quiz-v2-unmoved">
            {unmovedCopy(mastery.unmoved_reason)}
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
      </div>
    </section>
  );
}

/**
 * "Couldn't check this answer" (`Quiz Simulation.dc.html`:603-609).
 *
 * In the verdict's own row, because it stands in for one: the student
 * pressed Check and is owed either a verdict or a reason there is none.
 * `alert`, not `status`: nothing else on the screen changed, and the next
 * thing they do depends on knowing it. The request carries its own
 * client_request_id, so a second try cannot count twice.
 */
export function CheckFailed({ onRetry, className }: { onRetry: () => void; className?: string }) {
  return (
    <div
      role="alert"
      className={cn(
        "flex items-center gap-3 rounded-[14px] bg-err-soft px-4.5 py-3.5",
        s.up,
        className,
      )}
      data-testid="quiz-v2-check-failed"
    >
      <QuizArt name="error" size={18} className="text-err" />
      <span className="flex-1 text-[15px] font-semibold">
        Couldn&apos;t check this answer. Your answer is saved.
      </span>
      <Raised size="lg" onClick={onRetry} className="rounded-[12px]" data-testid="quiz-v2-check-retry">
        Try again
      </Raised>
    </div>
  );
}

export interface FeedbackCtaProps {
  result: QuizV2AnswerResult;
  /** §9.2: offered once, after a wrong main-round answer. */
  onTryAgain?: () => void;
  onNext?: () => void;
  /** "Continue" by default, per the handoff's `FB.cta`. */
  nextLabel?: string;
}

/**
 * The way forward, in the footer where Check was (`Quiz
 * Simulation.dc.html`:664).
 *
 * One key, never two: while a second attempt is on offer it is "Try
 * again", otherwise "Continue". It takes the banner's own tone, so the
 * colour the student has just read is the colour of the way forward (the
 * handoff's "Try again (orange)", "Try again (coral)", "Continue (green)").
 */
export function FeedbackCta({ result, onTryAgain, onNext, nextLabel = "Continue" }: FeedbackCtaProps) {
  const again = Boolean(result.can_try_again && onTryAgain);
  const act = again ? onTryAgain : onNext;
  if (!act) return null;
  return (
    <Raised
      size="lg"
      tone={CTA_TONE[result.outcome]}
      fill="solid"
      onClick={act}
      // No border, and the Check key's own width: it stands exactly where
      // Check stood, so the footer does not reflow under the student's
      // cursor at the moment they are told how they did.
      className={cn("min-w-28 border-transparent px-7 text-base", s.sq)}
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
}

/**
 * What "Why?" opens: the longer account, under the question (handoff
 * §6.1: "'Why?' / 'Hide why' toggles a longer explanation box under the
 * component"; `Quiz Simulation.dc.html`:595).
 *
 * The simulation only has an explanation to put here. The app has more
 * that is true and specific to this answer: which parts were right, what
 * each concept's mastery did, and why the quiz chose the question. All of
 * it is detail a student opens on purpose, which is why it is here and
 * not in the banner.
 */
export function FeedbackDetails({ result, why, onReport }: FeedbackDetailsProps) {
  const { feedback, mastery } = result;
  return (
    <section
      aria-label="Why"
      className={cn(
        "flex flex-col gap-3 rounded-[14px] border border-border bg-bg-panel px-5.5 py-4.5",
        s.up,
      )}
      data-testid="quiz-v2-why-panel"
    >
      <PartMarks parts={feedback.parts} />

      {/* The meters, one line per concept the answer touched. */}
      {mastery.concepts.length > 0 && (
        <ul className="flex flex-col gap-1" data-testid="quiz-v2-mastery">
          {mastery.concepts.map((change) => (
            <MasteryLine key={change.concept_id} change={change} />
          ))}
        </ul>
      )}

      {why}

      {onReport && (
        <button
          type="button"
          onClick={onReport}
          className="self-start text-xs underline opacity-70"
          data-testid="quiz-v2-report"
        >
          Report a problem
        </button>
      )}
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
