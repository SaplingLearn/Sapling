"use client";

/**
 * Quick reviews — what is due to be tested again (`Quick Reviews.dc.html`,
 * frame `16-review-card`).
 *
 * **A quick review is not a saved list.** It is the concepts FSRS says are
 * due, and pressing Start builds an ordinary quiz session on them. §9.3
 * already describes it that way: the misses a retry round could not fit
 * are not stored anywhere, because "their concepts already carry the wrong
 * observation, so FSRS makes them due and the review queue serves them".
 *
 * **It behaves exactly like any other quiz** (owner decision, 2026-12-05).
 * The reference frame says "No wager, no XP lost"; that is overridden. It
 * asks for a wager like any question and XP moves both ways — so there is
 * no second set of rules here, and nothing on this screen promises one.
 *
 * The two numbers that matter to a student are on the card before they
 * commit: how many questions, and roughly how long. "5 questions · about 6
 * minutes" is a decision someone can make between lectures; "you have a
 * backlog" is not.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { Raised } from "./kit";

export interface QuizV2ReviewConcept {
  concept_id: string;
  name: string;
  mastery: number;
  misconception?: boolean;
  /** The question this concept will be asked with, when the plan has one.
   *  The frame's row leads with it; without it the row leads with the name. */
  prompt?: string;
  /** "Lecture 5, slide 11" — drawn beside the concept when present. */
  source?: string;
}

export interface QuizV2ReviewPlan {
  due: QuizV2ReviewConcept[];
  /** The whole backlog, not only what this review takes. */
  due_total: number;
  /** `days: null` is "soon" — the stored schedule is behind the retention
   *  target, so the only honest claim is that it is coming. */
  upcoming: { concept_id: string; name: string; days: number | null }[];
  questions: number;
  minutes: number;
  course_id?: string | null;
}

/** Where these come from (the frame's own section), in the student's words. */
const SOURCES: { label: string; desc: string }[] = [
  {
    label: "Questions you missed",
    desc: "A wrong answer makes its concept due again sooner.",
  },
  {
    label: "Concepts fading",
    desc: "Everything you learn decays. These are the ones closest to the edge.",
  },
  {
    label: "Before an exam",
    desc: "Concepts on an upcoming exam come back more often.",
  },
];

function dueIn(days: number | null): string {
  if (days === null) return "soon";
  if (days <= 0) return "today";
  if (days === 1) return "tomorrow";
  return `in ${days} days`;
}

/**
 * The card, its contents, and what is coming.
 *
 * `onStart` takes the concept ids rather than reading them itself: the
 * screen owns the session, and a pane that could start one would be a
 * second place quizzes get built.
 */
export function QuizV2Reviews({
  plan,
  loading = false,
  starting = false,
  onStart,
  onBack,
}: {
  plan: QuizV2ReviewPlan | null;
  loading?: boolean;
  starting?: boolean;
  onStart: (conceptIds: string[]) => void;
  onBack?: () => void;
}) {
  if (loading) {
    return (
      <p role="status" className="text-md text-text-muted" data-testid="quiz-v2-reviews-loading">
        Checking what&apos;s due…
      </p>
    );
  }

  const due = plan?.due ?? [];
  const upcoming = plan?.upcoming ?? [];

  return (
    <section className="flex flex-col gap-6" data-testid="quiz-v2-reviews">
      <header className="flex flex-col gap-1">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="self-start text-md text-text-muted hover:text-text"
            data-testid="quiz-v2-reviews-back"
          >
            ‹ Quiz Builder
          </button>
        )}
        <h1 className="text-3xl text-text">Quick reviews</h1>
      </header>

      {due.length === 0 ? (
        <NothingDue upcoming={upcoming} />
      ) : (
        <>
          {/* The frame's "Due now" band (`Quick Reviews.dc.html`:90): an info
              tint, the count and time as its headline, and one line on where
              the questions came from. The frame's "No wager, no XP lost" is
              dropped (owner, 2026-12-05): a review asks for a wager and moves
              XP both ways like any quiz. */}
          <div
            className="flex flex-wrap items-center gap-6 rounded-xl bg-info-soft px-6 py-5.5"
            data-testid="quiz-v2-reviews-card"
          >
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="text-2xs tracking-[0.14em] text-info uppercase">Due now</span>
              <h2
                className="m-0 font-serif text-[30px] leading-[1.15] font-semibold tracking-[-0.015em] text-text"
                data-testid="quiz-v2-reviews-meta"
              >
                {plan!.questions} question{plan!.questions === 1 ? "" : "s"} · about{" "}
                {plan!.minutes} minute{plan!.minutes === 1 ? "" : "s"}
              </h2>
              <p className="m-0 max-w-[62ch] text-lg leading-[1.55] text-text">
                Sapling picked these from questions you missed and topics you haven&apos;t been
                tested on in a while. Answer them like any quiz question.
              </p>
              {/* The backlog, only when this review does not clear it. A
                  student taking all five should not be told there are five. */}
              {plan!.due_total > due.length && (
                <span className="text-md text-text-muted" data-testid="quiz-v2-reviews-backlog">
                  {due.length} of {plan!.due_total} concepts due
                </span>
              )}
            </div>
            <Raised
              tone="info"
              fill="solid"
              size="lg"
              onClick={() => onStart(due.map((c) => c.concept_id))}
              disabled={starting}
              data-testid="quiz-v2-reviews-start"
            >
              {starting ? "Building…" : "Start quick review"}
            </Raised>
          </div>

          <section className="flex flex-col gap-2">
            <div className="flex items-baseline gap-2.5">
              <h3 className="m-0 font-serif text-xl leading-tight font-semibold text-text">
                In this review
              </h3>
              <span className="text-md text-text-muted">
                Picked from what needs to be tested again.
              </span>
            </div>
            <ol className="flex flex-col gap-1.5" data-testid="quiz-v2-reviews-list">
              {due.map((concept, index) => (
                <li
                  key={concept.concept_id}
                  className="flex items-center gap-3 rounded-md border border-border bg-bg-panel px-3 py-2"
                  data-testid={`quiz-v2-reviews-item-${index}`}
                >
                  <span className="w-5 text-center text-sm text-text-muted">{index + 1}</span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span
                      className="truncate text-base font-semibold text-text"
                      data-testid={`quiz-v2-reviews-prompt-${index}`}
                    >
                      {concept.prompt ?? concept.name}
                    </span>
                    {concept.prompt && (
                      <span className="text-sm text-text-muted">
                        {concept.name}
                        {concept.source ? ` · ${concept.source}` : ""}
                      </span>
                    )}
                  </span>
                  {/* §16.4: a logged mix-up is the most useful thing this
                      row can say, so it says it rather than a percentage. */}
                  {concept.misconception && (
                    <span className="rounded-full bg-warn/15 px-2 py-0.5 text-xs text-warn">
                      Weak point
                    </span>
                  )}
                  <span className="text-sm tabular-nums text-text-muted">
                    {Math.round(concept.mastery * 100)}%
                  </span>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}

      {upcoming.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-base font-medium text-text">Coming up</h2>
          <ul className="flex flex-col gap-1" data-testid="quiz-v2-reviews-upcoming">
            {upcoming.map((row) => (
              <li
                key={row.concept_id}
                className="flex items-center justify-between gap-3 text-md text-text-dim"
              >
                <span>{row.name}</span>
                <span className="text-sm text-text-muted">{dueIn(row.days)}</span>
              </li>
            ))}
          </ul>
          {due.length > 0 && (
            <p className="text-md text-text-muted" data-testid="quiz-v2-reviews-keeping-up">
              Doing today&apos;s {due.length} keeps tomorrow short. Skipping them adds them to
              tomorrow.
            </p>
          )}
        </section>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-base font-medium text-text">Where these come from</h2>
        <ul className="flex flex-col gap-2" data-testid="quiz-v2-reviews-sources">
          {SOURCES.map((source) => (
            <li key={source.label} className="flex flex-col">
              <span className="text-md text-text">{source.label}</span>
              <span className="text-sm text-text-muted">{source.desc}</span>
            </li>
          ))}
        </ul>
      </section>
    </section>
  );
}

/**
 * Nothing due.
 *
 * A real and common state, and the one most likely to be written as an
 * apology. It is good news: it says so, and says when the next one lands
 * rather than leaving an empty screen.
 */
function NothingDue({ upcoming }: { upcoming: { name: string; days: number | null }[] }) {
  const next = upcoming[0];
  return (
    <div
      className={cn("flex flex-col gap-1 rounded-lg border border-border bg-bg-panel p-4")}
      data-testid="quiz-v2-reviews-empty"
    >
      <span className="text-lg text-text">Nothing due right now</span>
      <span className="text-md text-text-muted">
        {next
          ? `Next up: ${next.name}, ${dueIn(next.days)}.`
          : "Everything you've learned is still fresh."}
      </span>
    </div>
  );
}
