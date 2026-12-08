"use client";

/**
 * 8.6: `pe-library`. Your practice: every set made from the student's files,
 * with how it went, and the files they came from.
 *
 * The rows are SESSIONS made from a source set (a twin session names the
 * blueprint rows it came from), so "Practice exam 2" is a quiz the student
 * took or can still take. The score is the credit earned over the questions,
 * the same number the summary shows.
 *
 * The prototype's weakest-topic note ("Your next practice exam adds two
 * extra graph questions on Meiosis") promises a weighting nothing does, so
 * the side card carries the scores and the trend only.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { QuizV2SourceSetSummary } from "@/lib/quizV2/types";

import { quizStyles as s } from "../kit";
import { CARD, SECTION_LABEL } from "./PracticeFrame";
import { examScores, kindTitle, libraryRows, trendLine } from "./model";

export interface LibraryStepProps {
  sets: QuizV2SourceSetSummary[];
  onMakeAnother: () => void;
  /** Open one of the files' blueprint, to make more from it. */
  onOpenSet: (setId: string) => void;
  /** Start or review a row's session. Absent: the rows are a record only. */
  onOpenSession?: (sessionId: string, done: boolean) => void;
}

export function LibraryStep({ sets, onMakeAnother, onOpenSet, onOpenSession }: LibraryStepProps) {
  const rows = libraryRows(sets);
  const bars = examScores(rows);
  const trend = trendLine(bars);
  const files = sets.filter((set) => set.status === "ready");

  return (
    <div
      className={cn(
        "grid items-start gap-7",
        bars.length > 0 ? "grid-cols-[minmax(0,1fr)_--spacing(90)]" : "grid-cols-1",
      )}
      data-testid="quiz-v2-practice-library"
    >
      <div className="flex flex-col gap-4">
        <div className="flex items-end gap-4">
          <h2 className="h-serif m-0 flex-1 text-2xl">Your practice</h2>
          <Button
            onClick={onMakeAnother}
            data-testid="quiz-v2-practice-another"
            className={cn("whitespace-nowrap", s.raisedSm, "[--raise:var(--raise-neutral)]")}
          >
            <Icon name="plus" size={12} />
            Make another
          </Button>
        </div>

        {rows.length === 0 ? (
          // One sentence in the list's place, as the app's lists say it
          // (Recent activity, the upload modal): the ways out are the two
          // buttons already on this screen.
          <p className="m-0 text-md text-text-muted" data-testid="quiz-v2-practice-library-empty">
            You haven&apos;t made any practice from these files yet. Pick one below, or make another.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0" data-testid="quiz-v2-practice-sets">
            {rows.map((row) => {
              const homework = row.set.kind === "homework";
              return (
                <li
                  key={row.run.session_id}
                  data-testid={`quiz-v2-practice-set-${row.run.session_id}`}
                  className={cn(CARD, s.raisedCard, "flex items-center gap-3.5 p-3.5")}
                >
                  <span
                    className={cn(
                      "grid size-9 shrink-0 place-items-center rounded-sm",
                      homework ? "bg-warn-soft text-warn" : "bg-accent-soft text-accent",
                    )}
                  >
                    <Icon name={homework ? "art-notes" : "planner"} size={16} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="text-base font-semibold">{row.name}</span>
                    <span className="text-sm text-text-muted">{row.meta}</span>
                  </span>
                  <span className="flex w-22 flex-col text-right">
                    <span className="h-serif text-xl" data-testid="quiz-v2-practice-score">
                      {row.score}
                    </span>
                    <span className="text-xs text-text-muted">{row.scoreSub}</span>
                  </span>
                  {onOpenSession && (
                    <Button
                      variant={row.done ? "secondary" : "primary"}
                      onClick={() => onOpenSession(row.run.session_id, row.done)}
                      data-testid={`quiz-v2-practice-open-${row.run.session_id}`}
                      className={cn(
                        "w-20 justify-center",
                        s.raisedSm,
                        row.done ? "[--raise:var(--raise-neutral)]" : "[--raise:var(--raise-accent)]",
                      )}
                    >
                      {row.done ? "Review" : "Start"}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-col gap-2 pt-1.5" data-testid="quiz-v2-practice-files-list">
          <span className={SECTION_LABEL}>Your files</span>
          <div className="flex flex-wrap gap-2">
            {files.map((set) => (
              <Button
                key={set.id}
                onClick={() => onOpenSet(set.id)}
                data-testid={`quiz-v2-practice-source-${set.id}`}
              >
                <span className="text-2xs font-semibold text-accent">PDF</span>
                {set.titles.join(", ") || kindTitle(set.kind)}
                <span className="font-normal text-text-muted">
                  {set.included_count} {set.kind === "homework" ? "problems" : "questions"}
                </span>
              </Button>
            ))}
            <Button variant="ghost" onClick={onMakeAnother} data-testid="quiz-v2-practice-add-file">
              <Icon name="plus" size={12} />
              Add a file
            </Button>
          </div>
        </div>
      </div>

      {bars.length > 0 && (
        <aside
          aria-label="How you're doing"
          className={cn(CARD, "flex flex-col gap-3.5 p-5")}
          data-testid="quiz-v2-practice-scores"
        >
          <span className={SECTION_LABEL}>Practice exam scores</span>
          {/* A chart, so it stays its own drawing: the app has no bar chart
              to share. Hairline axis, token colours. */}
          <div
            role="img"
            aria-label={bars.map((b) => `Practice exam ${b.n} ${b.pct}%`).join(", ")}
            className="flex h-30 items-end gap-3.5 border-b border-border-strong px-1.5"
          >
            {bars.map((bar) => (
              <div key={bar.n} className="flex flex-col items-center gap-1">
                <span className="text-sm font-semibold">{bar.pct}%</span>
                <span
                  className="block w-11 rounded-t-sm bg-brand-forest-bright"
                  // Runtime: the score, as a height out of 120.
                  style={{ height: Math.round(bar.pct * 1.2) }}
                />
              </div>
            ))}
          </div>
          <div aria-hidden="true" className="flex gap-3.5 px-1.5 text-sm text-text-muted">
            {bars.map((bar) => (
              <span key={bar.n} className="w-11 text-center">
                {bar.n}
              </span>
            ))}
          </div>
          {trend && (
            <span className="text-base font-semibold text-sap-800" data-testid="quiz-v2-practice-trend">
              {trend}
            </span>
          )}
        </aside>
      )}
    </div>
  );
}
