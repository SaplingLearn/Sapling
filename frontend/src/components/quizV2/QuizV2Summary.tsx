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

function Stat({ value, label, testid }: { value: string; label: string; testid: string }) {
  return (
    <div className="flex flex-col gap-0.5" data-testid={testid}>
      <span className="text-2xl text-text">{value}</span>
      <span className="text-xs text-text-muted">{label}</span>
    </div>
  );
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

  return (
    <div className="flex flex-col gap-8" data-testid="quiz-v2-summary">
      <header className="flex flex-col gap-2">
        <p className="text-md text-text-muted">Session complete</p>
        <div className="flex items-baseline gap-4">
          <span className="text-4xl text-text" data-testid="quiz-v2-summary-score">
            {percent(t.score)}
          </span>
          {score && (
            <span className="text-md text-text-muted" data-testid="quiz-v2-summary-correct">
              {score.correct} of {score.total} right
            </span>
          )}
          <span className="text-md text-text-muted" data-testid="quiz-v2-summary-marks">
            {/* One decimal, because partial credit is real: "34 of 50" when
                the truth is 33.5 is a number a student can disprove. */}
            {Math.round(t.marks.earned * 10) / 10} of {t.marks.available} marks
          </span>
          {/* §9.4: absent when the flag is off, not shown as zero. */}
          {xpEnabled && (
            <span className="ml-auto text-md text-text-muted" data-testid="quiz-v2-summary-xp">
              {xpLabel(session.xp_delta ?? 0)}
            </span>
          )}
        </div>
      </header>

      <section className="flex flex-col gap-2">
        <h2 className="text-md text-text">Marks by question</h2>
        <ol className="flex items-end gap-1" data-testid="quiz-v2-marks-by-question">
          {items.map((item, i) => {
            const main = mainAnswer(item);
            const credit = main?.credit ?? 0;
            return (
              <li
                key={item.id}
                className="flex flex-1 flex-col items-center gap-1"
                data-testid={`quiz-v2-mark-${i}`}
              >
                <span className="flex h-12 w-full items-end rounded-xs bg-bg-subtle">
                  <span
                    className={cn(
                      "w-full rounded-xs",
                      !main
                        ? "bg-border"
                        : credit >= 0.999
                          ? "bg-accent"
                          : credit > 0
                            ? "bg-warn"
                            : "bg-err",
                    )}
                    // Runtime: the mark this question earned. A skipped one
                    // keeps a visible sliver so the column is not mistaken
                    // for a question that was never asked.
                    style={{ height: `${Math.max(6, credit * 100)}%` }}
                  />
                </span>
                <span className="text-2xs text-text-muted">{i + 1}</span>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="flex flex-wrap gap-8">
        <Stat
          value={clock(t.timeMs)}
          label={budgetMs ? `of ${clock(budgetMs)} used` : "spent"}
          testid="quiz-v2-summary-time"
        />
        <Stat
          value={t.answered ? percent(t.correct / t.answered) : "—"}
          label="Answered correctly"
          testid="quiz-v2-summary-accuracy"
        />
        <Stat value={String(t.hintsUsed)} label="Hints used" testid="quiz-v2-summary-hints" />
        <Stat
          value={t.confidence ? WAGER_LABEL[t.confidence] : "—"}
          label="Average confidence"
          testid="quiz-v2-summary-confidence"
        />
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-md text-text">Your answers</h2>
        <p className="text-md text-text-muted" data-testid="quiz-v2-answers-line">
          {answersLine(t)}
        </p>
      </section>

      {mastery.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-md text-text">Mastery</h2>
          <ul className="flex flex-col gap-2" data-testid="quiz-v2-summary-mastery">
            {mastery.map((m) => {
              const rose = m.after > m.before;
              return (
                <li
                  key={m.concept_id}
                  className="flex items-center gap-3"
                  data-testid={`quiz-v2-summary-mastery-${m.concept_id}`}
                >
                  <span className="w-40 shrink-0 text-md text-text">{m.name}</span>
                  <span className="h-1.5 flex-1 overflow-hidden rounded-xs bg-bg-subtle">
                    <span
                      className="block h-full rounded-xs bg-accent"
                      // Runtime: the meter. 100% fills it completely —
                      // §9.5 calls that out, because a bar that never quite
                      // reaches the end tells a mastered student they are
                      // not.
                      style={{ width: `${Math.round(m.after * 100)}%` }}
                    />
                  </span>
                  <span className="w-20 text-right text-md tabular-nums text-text-muted">
                    {percent(m.after)}
                    {m.after !== m.before && (
                      <span className="ml-1 text-xs text-text-dim">
                        {rose ? "+" : "−"}
                        {Math.abs(Math.round((m.after - m.before) * 100))}
                      </span>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {learned.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-md text-text">What you learned</h2>
          <ul className="flex flex-col gap-1.5" data-testid="quiz-v2-learned">
            {learned.map((line, i) => (
              <li key={i} className="text-md leading-6 text-text">
                <span className="font-medium">{line.name}.</span> {line.text}
              </li>
            ))}
          </ul>
        </section>
      )}

      {handoffs.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-md text-text">What next</h2>
          <div className="flex flex-wrap gap-2" data-testid="quiz-v2-summary-handoffs">
            {handoffs.map((cta) => (
              <a
                key={cta.key}
                href={cta.href}
                className="rounded-sm border border-border px-3 py-1.5 text-md text-text hover:bg-bg-subtle"
                data-testid={cta.testId}
              >
                {cta.label}
              </a>
            ))}
          </div>
        </section>
      )}

      <footer className="flex flex-wrap items-center gap-3">
        {onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-sm bg-accent px-4 py-2 text-md text-bg"
            data-testid="quiz-v2-summary-retry"
          >
            Retry what you missed
          </button>
        )}
        {onGraph && (
          <button
            type="button"
            onClick={onGraph}
            className="text-md text-text-muted underline"
            data-testid="quiz-v2-summary-graph"
          >
            View in knowledge graph
          </button>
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
        {onHub && (
          <button
            type="button"
            onClick={onHub}
            className="text-md text-text-muted underline"
            data-testid="quiz-v2-summary-hub"
          >
            Back to study hub
          </button>
        )}
      </footer>
    </div>
  );
}
