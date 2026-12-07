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

import type { QuizV2RetryMissed } from "@/lib/quizV2/types";

import { QuizArt, Raised, quizStyles as q } from "./kit";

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
  /** The retry round's own questions, as the frame lists them (`retryIntro`,
   *  `Quiz Simulation.dc.html`:706). Absent = the count-only intro. */
  missed?: QuizV2RetryMissed[];
  /** Missed QUESTIONS that did not fit the round. */
  moreSaved?: number;
}

const REASON: Record<"sure" | "weak", string> = { sure: "You were sure", weak: "Weak point" };

/** The frame's version: one row per missed question, then the two keys. */
function MissedIntro({
  missed,
  moreSaved,
  onStart,
  onSkip,
  starting,
}: {
  missed: QuizV2RetryMissed[];
  moreSaved: number;
  onStart: () => void;
  onSkip: () => void;
  starting: boolean;
}) {
  const n = missed.length;
  return (
    <div className="mx-auto flex w-full max-w-160 flex-col gap-6.5" data-testid="quiz-v2-retry-intro">
      <div className="flex flex-col gap-2">
        {/* The frame's gold-brown; --warn-ink is the nearest token. */}
        <span className="text-2xs tracking-[0.14em] text-warn-ink uppercase" data-testid="quiz-v2-retry-eyebrow">
          Retry round
        </span>
        <h1
          className="m-0 font-serif text-[40px] leading-[1.15] font-medium tracking-[-0.015em] text-text"
          data-testid="quiz-v2-retry-title"
        >
          {n} question{n === 1 ? "" : "s"} to fix before you finish
        </h1>
        <p className="m-0 text-lg leading-[1.55] text-text-dim" data-testid="quiz-v2-retry-lead">
          Get them right now and they count as fixed. No wager this time.
        </p>
      </div>

      <ul className="m-0 flex list-none flex-col border-t border-border p-0" data-testid="quiz-v2-retry-missed">
        {missed.map((m, i) => (
          <li
            key={m.item_id}
            className={cn("flex items-center gap-3.5 border-b border-border py-3.5", q.up)}
            // Runtime: the frame staggers its rows 0.1s apart.
            style={{ animationDelay: `${0.15 + i * 0.1}s` }}
            data-testid={`quiz-v2-retry-missed-${i}`}
          >
            <span className="grid size-7 shrink-0 place-items-center rounded-sm bg-state-struggle text-white">
              <QuizArt name="cross" size={11} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              {m.concept && <span className="text-[15px] font-bold text-text">{m.concept}</span>}
              <span className="truncate text-md text-text-muted" title={m.prompt}>
                {m.prompt}
              </span>
            </span>
            {m.reason && (
              <span
                className="shrink-0 text-sm font-semibold whitespace-nowrap text-warn-ink"
                data-testid={`quiz-v2-retry-reason-${i}`}
              >
                {REASON[m.reason]}
              </span>
            )}
          </li>
        ))}
      </ul>

      {moreSaved > 0 && (
        <p
          className="-mt-3 flex items-center gap-2.5 text-base text-text-dim"
          data-testid="quiz-v2-retry-review"
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="shrink-0 text-info">
            <path d="M7 3h11a2 2 0 0 1 2 2v11h-2V5H7z" />
            <path d="M4 7h11a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2z" />
          </svg>
          {moreSaved} more {moreSaved === 1 ? "question" : "questions"} saved to your Quick Review
        </p>
      )}

      <div className="flex justify-end gap-3">
        <Raised size="lg" onClick={onSkip} data-testid="quiz-v2-retry-skip">
          Skip to results
        </Raised>
        <Raised
          size="lg"
          onClick={onStart}
          disabled={starting}
          // The frame's retry gold, not the green of Check and Continue.
          className="border-state-progress bg-state-progress text-white [--raise:var(--warn-ink)]"
          data-testid="quiz-v2-retry-start"
        >
          {starting ? "Starting…" : "Start retry"}
        </Raised>
      </div>
    </div>
  );
}

export function QuizV2RetryIntro({
  count,
  savedToReview,
  onStart,
  onSkip,
  onReviewQueue,
  starting = false,
  missed,
  moreSaved = 0,
}: QuizV2RetryIntroProps) {
  if (missed && missed.length > 0) {
    return (
      <MissedIntro
        missed={missed}
        moreSaved={moreSaved}
        onStart={onStart}
        onSkip={onSkip}
        starting={starting}
      />
    );
  }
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
              "[--raise:var(--raise-accent)] disabled:bg-bg-subtle disabled:text-ink-400",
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
