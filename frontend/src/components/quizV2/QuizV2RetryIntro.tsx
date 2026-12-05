"use client";

/**
 * The retry round's intro (Phase 3 step 14; spec §9.3).
 *
 * Between the last question and the summary, for a student who got some
 * wrong. Its job is to set the right expectation before they start, because
 * two things about this round are counter-intuitive and both matter:
 *
 * **These are not the questions you missed.** §9.3 serves ISOMORPHS — same
 * concept, same type, same difficulty, a surface the student has not met.
 * Re-serving the missed item would be a memory test: they have seen the
 * key, so the second answer measures how well they read the feedback. A
 * student expecting their own question back and getting a different one
 * would reasonably think the quiz had lost track.
 *
 * **The ones that are not here are not forgotten.** Everything above five
 * goes to the review queue, where the learning system serves it when FSRS
 * says it is due — which is better spacing than a longer round tonight.
 * Saying so is the difference between "we dropped them" and "they are
 * scheduled", and the link is what makes the claim checkable.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { quizStyles as q } from "./kit";

export const RETRY_COPY = {
  eyebrow: "One more pass",
  lead: "A second go at what you missed — in a new form, so it measures what you know rather than what you just read.",
  none: "Nothing to retry. Everything you missed is in your review queue.",
  start: "Start retry round",
  skip: "Skip to the summary",
};

/** §9.3's cap. Shown, not just enforced: a student who missed nine should
 *  know why they are seeing five. */
export const MAX_RETRY = 5;

export interface QuizV2RetryIntroProps {
  /** How many isomorphs the server actually found. */
  count: number;
  /** §9.3's third rule: CONCEPTS handed to the review queue, not items —
   *  that is what the student will actually meet there. */
  savedToReview: number;
  onStart: () => void;
  onSkip: () => void;
  /** Due on Study. Omitted when Study is hidden for this student. */
  onReviewQueue?: () => void;
  starting?: boolean;
}

export function QuizV2RetryIntro({
  count,
  savedToReview,
  onStart,
  onSkip,
  onReviewQueue,
  starting = false,
}: QuizV2RetryIntroProps) {
  return (
    <div className="flex flex-col gap-5" data-testid="quiz-v2-retry-intro">
      <div className="flex flex-col gap-1.5">
        <span className="text-2xs font-medium uppercase tracking-[0.14em] text-text-muted">
          {RETRY_COPY.eyebrow}
        </span>
        <h1 className="font-serif text-3xl text-text" data-testid="quiz-v2-retry-title">
          {count > 0
            ? `${count} question${count === 1 ? "" : "s"} to try again`
            : "Nothing to retry"}
        </h1>
        <p className="text-base text-text-muted" data-testid="quiz-v2-retry-lead">
          {count > 0 ? RETRY_COPY.lead : RETRY_COPY.none}
        </p>
      </div>

      {savedToReview > 0 && (
        <p className="text-md text-text-dim" data-testid="quiz-v2-retry-review">
          {savedToReview} more {savedToReview === 1 ? "concept is" : "concepts are"} in
          your review queue — they come back when they are due.
          {onReviewQueue && (
            <>
              {" "}
              <button
                type="button"
                onClick={onReviewQueue}
                className="font-medium text-accent underline"
                data-testid="quiz-v2-retry-review-link"
              >
                Due on Study
              </button>
            </>
          )}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        {count > 0 && (
          <button
            type="button"
            onClick={onStart}
            disabled={starting}
            className={cn(
              "h-14 rounded-xl bg-accent px-7 text-lg font-bold text-accent-fg",
              "[--raise:var(--raise-accent)] disabled:opacity-60",
              q.raised,
            )}
            data-testid="quiz-v2-retry-start"
          >
            {starting ? "Starting…" : RETRY_COPY.start}
          </button>
        )}
        <button
          type="button"
          onClick={onSkip}
          className={cn(
            "h-14 rounded-xl border-[1.5px] border-border bg-bg-panel px-6 text-base font-semibold text-text",
            "[--raise:var(--raise-neutral)]",
            q.raised,
          )}
          data-testid="quiz-v2-retry-skip"
        >
          {count > 0 ? RETRY_COPY.skip : "See the summary"}
        </button>
      </div>
    </div>
  );
}
