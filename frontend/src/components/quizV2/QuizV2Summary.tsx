"use client";

/**
 * Session summary (Phase 3 step 14; spec §9.5).
 *
 * The simulation's `summary` frame: the headline with the session's net
 * mastery XP, the squares and three numbers, the mastery rows with the time
 * per question under them, what you learned beside them, and the two keys.
 *
 * **It reports, it does not congratulate.** A summary that says "Great
 * job!" after 34 of 50 is talking past the student. The numbers are the
 * praise when they are good, and when they are not, the next step is more
 * use than a compliment.
 *
 * **Every number is the main round's** (`summary.ts`). Counting the retry
 * would have the quiz mark its own homework; the retries get their own
 * gold squares and a clause in the caption instead, because "2 missed, 2
 * fixed on retry" is worth saying and is not the same claim as getting them
 * right first time.
 */

import React from "react";

import { cn } from "@/lib/cn";
import type { QuizV2Item, QuizV2MasteryChange, QuizV2Session } from "@/lib/quizV2/types";

import type { HandoffCta } from "@/lib/learningHandoffs";

import { percent } from "./Feedback";
import { Raised, quizStyles as s } from "./kit";
import {
  AnswerSquares,
  Confetti,
  MasteryRow,
  SummaryStats,
  SummaryXp,
  TimeChart,
  useSettled,
} from "./summaryParts";
import {
  answersLine,
  clock,
  leveledUp,
  mainAnswer,
  markOf,
  retryMarksOf,
  tally,
  timeNote,
} from "./summary";
import type { TimeBar } from "./summary";

export interface LearnedLine {
  name: string;
  text: string;
}

export interface QuizV2SummaryProps {
  session: QuizV2Session;
  items: QuizV2Item[];
  /** "BIO 201 · Meiosis": the course and the scope. Falls back to the
   *  practised concepts' names. */
  heading?: string;
  /** Question type key to its display name, from `GET /config`'s type list,
   *  for the time chart ("Q7 Case study"). */
  typeNames?: Record<string, string>;
  /** §9.5's meters. Supplied by the caller: they are the learner model's,
   *  not something a client may compute. */
  mastery?: QuizV2MasteryChange[];
  /** One short paragraph per concept, written by the server. Draws nothing
   *  when absent: the text is never made up here. */
  learned?: LearnedLine[];
  /** §19.3.6: the exits the BACKEND decided this result earns, built into
   *  labels by `learningHandoffs.quizSummaryCtas`. An empty list is a real
   *  answer — when nothing became evidence there is no next step to offer,
   *  and the mastery section says why instead. */
  handoffs?: HandoffCta[];
  /** `POST /complete`'s own count. Kept so the caller's wiring is unchanged;
   *  the frame's headline number is the share answered correctly. */
  score?: { correct: number; answered: number; total: number } | null;
  xpEnabled?: boolean;
  onGraph?: () => void;
  onStudyGuide?: () => void;
  onHub?: () => void;
  /** "Run it again": back to Session start with fresh state. */
  onRunAgain?: () => void;
  /** Retry what was missed, when a retry round is still on offer. */
  onRetry?: () => void;
}

/** "ordering_rank" -> "Ordering rank", for a type the caller gave no name. */
function humanize(key: string): string {
  const spaced = key.replace(/_/g, " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

export function QuizV2Summary({
  session,
  items,
  heading,
  typeNames = {},
  mastery = [],
  learned = [],
  handoffs = [],
  xpEnabled = false,
  onGraph,
  onStudyGuide,
  onHub,
  onRunAgain,
  onRetry,
}: QuizV2SummaryProps) {
  const t = tally(items);
  const settled = useSettled();
  const marks = items.map(markOf);
  const retryMarks = retryMarksOf(items);
  const bars: TimeBar[] = items.map((item, i) => ({
    ms: mainAnswer(item)?.time_ms ?? 0,
    aimMs: item.recommended_ms ?? 0,
    name: `Q${i + 1} ${typeNames[item.type] ?? humanize(item.type ?? "")}`,
  }));

  return (
    <div className="relative flex flex-col gap-9" data-testid="quiz-v2-summary">
      <Confetti />
      <header className={cn("flex flex-wrap items-end justify-between gap-6", s.up)}>
        <div className="flex flex-col gap-1.5">
          <span className="text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
            {/* The course and scope when the caller has them; otherwise the
                concepts it asked about, the only name a session has that a
                student would recognise (§3.2 keeps text off the row). */}
            {heading || mastery.map((m) => m.name).join(" · ") || "This session"}
          </span>
          {/* It reports; it does not congratulate. A summary that says
              "Great job!" after 34 of 50 is talking past the student. */}
          <h1 className="m-0 font-serif text-[40px] leading-tight font-medium tracking-[-0.02em]">
            Session complete
          </h1>
        </div>
        {/* §9.4: absent when the flag is off, not shown as zero. */}
        {xpEnabled && <SummaryXp total={session.xp_delta ?? 0} settled={settled} />}
      </header>

      <section
        aria-label="Results"
        className="flex flex-wrap items-center gap-10 border-y border-border py-5"
      >
        <div className="shrink-0 border-r border-border pr-10">
          <AnswerSquares marks={marks} retryMarks={retryMarks} caption={answersLine(t)} />
        </div>
        <SummaryStats
          stats={[
            {
              path: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z",
              value: percent(t.score),
              label: "Answered correctly",
              testid: "quiz-v2-summary-score",
            },
            {
              icon: "art-bulb",
              value: String(t.hintsUsed),
              label: "Hints used",
              tone: "warn",
              testid: "quiz-v2-summary-hints",
            },
            {
              path: "M5 12h14M13 6l6 6-6 6",
              value: String(t.returned),
              label: "Skipped and returned",
              tone: "info",
              testid: "quiz-v2-summary-skipped",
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
                    leveled={leveledUp(m.before, m.after)}
                    conceptId={m.concept_id}
                    settled={settled}
                    testid={`quiz-v2-summary-mastery-${m.concept_id}`}
                  />
                ))}
              </div>
            </>
          )}
          {/* Only a session with a stopwatch has times to chart. */}
          {t.timeMs > 0 && (
            <div data-testid="quiz-v2-summary-time">
              <TimeChart
                bars={bars}
                total={clock(t.timeMs)}
                note={timeNote(bars)}
                settled={settled}
              />
            </div>
          )}
        </section>

        {learned.length > 0 && (
          <section className="flex flex-col gap-4.5">
            <span className="mb-1 text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
              What you learned
            </span>
            {learned.map((line, i) => (
              <p
                key={i}
                data-testid="quiz-v2-learned"
                className={cn("m-0 text-lg leading-relaxed text-pretty text-text-dim", s.up)}
                // Runtime: each paragraph arrives after the one before it,
                // so they read as sentences rather than a wall.
                style={{ animationDelay: `${600 + i * 200}ms` }}
              >
                <strong className="font-semibold text-text">{line.name}.</strong> {line.text}
              </p>
            ))}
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

      {(onGraph || onRetry || onStudyGuide) && (
        <div className="flex flex-wrap items-center justify-center gap-4">
          {onRetry && (
            <Raised size="lg" onClick={onRetry} data-testid="quiz-v2-summary-retry">
              Retry what you missed
            </Raised>
          )}
          {onGraph && (
            <Raised size="lg" onClick={onGraph} data-testid="quiz-v2-summary-graph">
              View in knowledge graph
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
        </div>
      )}

      {/* The two ways out. "Run it again" is the loud one because a student
          who finished a session and is still here usually wants another; the
          hub is the quiet, always-available exit. */}
      <footer className="flex h-28 items-center justify-center gap-4 border-t border-border">
        {onHub && (
          <Raised
            size="lg"
            className="h-15 w-80 text-[15px]"
            onClick={onHub}
            data-testid="quiz-v2-summary-hub"
          >
            Back to study hub
          </Raised>
        )}
        {onRunAgain && (
          <Raised
            size="lg"
            tone="accent"
            fill="solid"
            className="h-15 w-80 text-[17px]"
            onClick={onRunAgain}
            data-testid="quiz-v2-summary-run-again"
          >
            Run it again
          </Raised>
        )}
      </footer>
    </div>
  );
}
