"use client";

/**
 * Session summary (Phase 3 step 14; spec §9.5).
 *
 * The handoff's banded layout: the headline, marks by question, time and
 * confidence, the answers breakdown, the mastery bars, what you learned,
 * and three ways onward.
 *
 * **It reports, it does not congratulate.** A summary that says "Great
 * job!" after 34 of 50 is talking past the student. The numbers are the
 * praise when they are good, and when they are not, the next step is more
 * use than a compliment.
 *
 * **Every number is the main round's** (`summary.ts`). Counting the retry
 * would have the quiz mark its own homework; the retries get their own
 * sentence instead, because "2 missed, all right on retry" is worth saying
 * and is not the same claim as getting them right first time.
 */

import React from "react";

import { cn } from "@/lib/cn";
import type { QuizV2Item, QuizV2MasteryChange, QuizV2Session } from "@/lib/quizV2/types";

import type { HandoffCta } from "@/lib/learningHandoffs";

import { percent, xpLabel } from "./Feedback";
import { Raised, quizStyles as s } from "./kit";
import {
  AnswerSquares,
  Confetti,
  MasteryRow,
  SummaryStats,
  TimeChart,
  type AnswerMark,
} from "./summaryParts";
import { WAGER_LABEL, answersLine, clock, mainAnswer, tally } from "./summary";

export interface LearnedLine {
  name: string;
  text: string;
}

export interface QuizV2SummaryProps {
  session: QuizV2Session;
  items: QuizV2Item[];
  /** §9.5's meters. Supplied by the caller: they are the learner model's,
   *  not something a client may compute. */
  mastery?: QuizV2MasteryChange[];
  learned?: LearnedLine[];
  /** §19.3.6: the exits the BACKEND decided this result earns, built into
   *  labels by `learningHandoffs.quizSummaryCtas`. An empty list is a real
   *  answer — when nothing became evidence there is no next step to offer,
   *  and the mastery section says why instead. */
  handoffs?: HandoffCta[];
  /** `POST /complete`'s own count, when the finalise came back. Shown
   *  beside the credit percentage because they are different claims: 9/12
   *  right is not the same number as 78% of the marks, and a student
   *  comparing them should see both rather than wonder which is wrong. */
  score?: { correct: number; answered: number; total: number } | null;
  xpEnabled?: boolean;
  onGraph?: () => void;
  onStudyGuide?: () => void;
  onHub?: () => void;
  onRetry?: () => void;
}

/** One question's mark, as the squares draw it. */
function markOf(item: QuizV2Item): AnswerMark {
  const main = mainAnswer(item);
  if (!main) return "unanswered";
  const credit = main.credit ?? 0;
  return credit >= 0.999 ? "correct" : credit > 0 ? "partial" : "wrong";
}

export function QuizV2Summary({
  session,
  items,
  mastery = [],
  learned = [],
  handoffs = [],
  score = null,
  xpEnabled = false,
  onGraph,
  onStudyGuide,
  onHub,
  onRetry,
}: QuizV2SummaryProps) {
  const t = tally(items);
  const budgetMs = session.budget_ms ?? 0;
  const marks = items.map(markOf);
  const perItem = items.map((item) => mainAnswer(item)?.time_ms ?? 0);

  // The score that earns a celebration. Below it the summary reports
  // plainly: confetti over 40% would be the app telling a student that
  // was fine, which is both untrue and the thing that stops them
  // believing the praise when it comes.
  const celebrate = t.score >= 0.8;

  return (
    <div className="relative flex flex-col gap-9" data-testid="quiz-v2-summary">
      {celebrate && <Confetti />}
      <header className={cn("flex flex-wrap items-end justify-between gap-6", s.up)}>
        <div className="flex flex-col gap-1.5">
          <span className="text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
            {/* The concepts it asked about — the only name a session has
                that a student would recognise (§3.2 keeps text off the
                row itself). */}
            {mastery.map((m) => m.name).join(" · ") || "This session"}
          </span>
          {/* It reports; it does not congratulate. A summary that says
              "Great job!" after 34 of 50 is talking past the student. */}
          <h1 className="m-0 font-serif text-[40px] leading-tight font-medium tracking-[-0.02em]">
            Session complete
          </h1>
        </div>
        {/* §9.4: absent when the flag is off, not shown as zero. */}
        {xpEnabled && (
          <span
            className="inline-flex items-center gap-2.5 font-serif text-[40px] leading-none font-semibold tracking-[-0.02em] whitespace-nowrap tabular-nums"
            data-testid="quiz-v2-summary-xp"
          >
            <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true" className="text-xp-gold">
              <path d="M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z" fill="currentColor" />
            </svg>
            {xpLabel(session.xp_delta ?? 0)}
          </span>
        )}
      </header>

      <section
        aria-label="Results"
        className="flex flex-wrap items-center gap-10 border-y border-border py-5"
      >
        <div className="shrink-0 border-r border-border pr-10">
          <AnswerSquares marks={marks} caption={answersLine(t)} />
        </div>
        <SummaryStats
          stats={[
            {
              icon: "art-check",
              value: score ? `${score.correct} of ${score.total}` : percent(t.score),
              // Two different claims, and a student comparing them should
              // see both rather than wonder which is wrong.
              label: `right · ${Math.round(t.marks.earned * 10) / 10} of ${t.marks.available} marks`,
              testid: "quiz-v2-summary-score",
            },
            {
              icon: "clock",
              value: clock(t.timeMs),
              label: budgetMs ? `of ${clock(budgetMs)} suggested` : "spent",
              tone: "info",
              testid: "quiz-v2-summary-time",
            },
            {
              icon: "art-bulb",
              value: String(t.hintsUsed),
              label: t.confidence
                ? `hints · mostly ${WAGER_LABEL[t.confidence].toLowerCase()}`
                : "hints used",
              tone: "warn",
              testid: "quiz-v2-summary-hints",
            },
          ]}
        />
      </section>

      <div className="grid gap-16 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section className="flex flex-col">
          {mastery.length > 0 && (
            <>
              <span className="mb-1 text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
                Mastery
              </span>
              <div data-testid="quiz-v2-summary-mastery">
                {mastery.map((m) => (
                  <MasteryRow
                    key={m.concept_id}
                    name={m.name}
                    before={m.before}
                    after={m.after}
                    leveled={m.after >= 0.9 && m.before < 0.9}
                    testid={`quiz-v2-summary-mastery-${m.concept_id}`}
                  />
                ))}
              </div>
            </>
          )}
          {perItem.some((ms) => ms > 0) && (
            <TimeChart perItem={perItem} total={clock(t.timeMs)} />
          )}
        </section>

        {learned.length > 0 && (
          <section className="flex flex-col gap-4.5">
            <span className="text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
              What you learned
            </span>
            <ul className="flex flex-col gap-4.5" data-testid="quiz-v2-learned">
              {learned.map((line, i) => (
                <li
                  key={i}
                  className={cn("text-lg leading-relaxed text-balance text-text", s.up)}
                  // Runtime: each line arrives after the one before it,
                  // so they read as sentences rather than a wall.
                  style={{ animationDelay: `${600 + i * 200}ms` }}
                >
                  <strong className="font-semibold">{line.name}.</strong> {line.text}
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {handoffs.length > 0 && (
        <section className="flex flex-col gap-3">
          <span className="text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
            What next
          </span>
          <div className="flex flex-wrap gap-3" data-testid="quiz-v2-summary-handoffs">
            {handoffs.map((cta) => (
              <a
                key={cta.key}
                href={cta.href}
                className={cn(
                  "inline-flex h-12 items-center gap-2 rounded-md border-[1.5px] border-border bg-bg-panel px-5 text-base font-semibold text-text",
                  "[--raise:var(--raise-neutral)]",
                  s.raised,
                )}
                data-testid={cta.testId}
              >
                {cta.label}
              </a>
            ))}
          </div>
        </section>
      )}

      {/* The two ways out, weighted. "Run it again" is loud because a
          student who finished a session and is still here usually wants
          another; the hub is the quiet, always-available exit. */}
      <footer className="flex flex-wrap items-center justify-center gap-4 border-t border-border pt-7">
        {onHub && (
          <Raised size="lg" className="w-80" onClick={onHub} data-testid="quiz-v2-summary-hub">
            Back to study hub
          </Raised>
        )}
        {onGraph && (
          <Raised size="lg" onClick={onGraph} data-testid="quiz-v2-summary-graph">
            View in knowledge graph
          </Raised>
        )}
        {/* The one loud key, and only when there is something to retry:
            a loud button that leads nowhere in particular is how a
            summary ends up being clicked past. */}
        {onRetry && (
          <Raised
            size="lg"
            tone="accent"
            fill="solid"
            className="w-80 text-lg"
            onClick={onRetry}
            data-testid="quiz-v2-summary-retry"
          >
            Retry what you missed
          </Raised>
        )}
        {onStudyGuide && (
          <button
            type="button"
            onClick={onStudyGuide}
            className="text-md text-text-muted underline"
            data-testid="quiz-v2-summary-guide"
          >
            Open updated study guide
          </button>
        )}
      </footer>
    </div>
  );
}
