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
import { cn } from "@/lib/cn";
import type { QuizV2SourceSetSummary } from "@/lib/quizV2/types";

import { quizStyles as s } from "../kit";
import { CARD, SECTION_LABEL } from "./PracticeFrame";
import { examScores, kindTitle, libraryRows, trendLine } from "./model";

/** The two row icons (`EXI`, `HWI`), drawn as in the prototype. */
const EXAM_ICON = "M9 3h6v3H9zM7 4.5H5V21h14V4.5h-2M9 14l2 2 4-4";
const HOMEWORK_ICON = "M5 4h14v16H5zM9 8h6M9 12h6M9 16h4";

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
      className={cn("grid items-start gap-7", bars.length > 0 ? "grid-cols-[minmax(0,1fr)_360px]" : "grid-cols-1")}
      data-testid="quiz-v2-practice-library"
    >
      <div className="flex flex-col gap-4.5">
        <div className="flex items-end gap-4">
          <h2 className="m-0 flex-1 font-serif text-3xl leading-tight font-semibold tracking-[-0.015em]">
            Your practice
          </h2>
          <button
            type="button"
            onClick={onMakeAnother}
            data-testid="quiz-v2-practice-another"
            className={cn(
              "inline-flex h-11 items-center gap-2 rounded-quiz-key border-[1.5px] border-border bg-bg-panel px-4.5 text-md font-bold whitespace-nowrap hover:bg-bg-subtle",
              s.raisedSm,
              "[--raise:var(--raise-neutral)]",
            )}
          >
            <Icon name="art-plus" size={12} />
            Make another
          </button>
        </div>

        {rows.length === 0 ? (
          <p
            className="m-0 rounded-lg border-[1.5px] border-dashed border-border-strong bg-bg-subtle px-5 py-6 text-base text-text-muted"
            data-testid="quiz-v2-practice-library-empty"
          >
            You haven&apos;t made any practice from these files yet. Pick one below, or make another.
          </p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-4.5 p-0" data-testid="quiz-v2-practice-sets">
            {rows.map((row) => {
              const homework = row.set.kind === "homework";
              return (
                <li
                  key={row.run.session_id}
                  data-testid={`quiz-v2-practice-set-${row.run.session_id}`}
                  className="flex items-center gap-4 rounded-lg border-[1.5px] border-border bg-bg-panel px-4.5 py-4 shadow-[0_4px_0_var(--raise-neutral)]"
                >
                  <span
                    className={cn(
                      "grid size-11 shrink-0 place-items-center rounded-quiz-key",
                      homework ? "bg-warn-soft text-warn" : "bg-sap-100 text-brand-forest",
                    )}
                  >
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d={homework ? HOMEWORK_ICON : EXAM_ICON} />
                    </svg>
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <strong className="text-lg">{row.name}</strong>
                    <span className="text-md text-text-muted">{row.meta}</span>
                  </span>
                  <span className="flex w-22 flex-col text-right">
                    <span className="font-serif text-2xl leading-tight font-semibold" data-testid="quiz-v2-practice-score">
                      {row.score}
                    </span>
                    <span className="text-sm text-text-muted">{row.scoreSub}</span>
                  </span>
                  {onOpenSession && (
                    <button
                      type="button"
                      onClick={() => onOpenSession(row.run.session_id, row.done)}
                      data-testid={`quiz-v2-practice-open-${row.run.session_id}`}
                      className={cn(
                        "inline-flex h-10.5 w-24 items-center justify-center rounded-quiz-key border-[1.5px] text-base font-bold",
                        s.raisedSm,
                        row.done
                          ? "border-border bg-bg-panel text-text [--raise:var(--raise-neutral)]"
                          : "border-brand-forest bg-brand-forest text-white [--raise:var(--raise-accent)]",
                      )}
                    >
                      {row.done ? "Review" : "Start"}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-col gap-2.5 pt-1.5" data-testid="quiz-v2-practice-files-list">
          <span className={SECTION_LABEL}>Your files</span>
          <div className="flex flex-wrap gap-2.5">
            {files.map((set) => (
              <button
                key={set.id}
                type="button"
                onClick={() => onOpenSet(set.id)}
                data-testid={`quiz-v2-practice-source-${set.id}`}
                className={cn(CARD, "inline-flex h-11 items-center gap-2.5 px-3.5 text-md font-semibold text-text hover:bg-bg-subtle")}
              >
                <span className="text-2xs font-extrabold text-err">PDF</span>
                {set.titles.join(", ") || kindTitle(set.kind)}
                <span className="font-medium text-text-muted">
                  {set.included_count} {set.kind === "homework" ? "problems" : "questions"}
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={onMakeAnother}
              data-testid="quiz-v2-practice-add-file"
              className="inline-flex h-11 items-center gap-2 rounded-quiz-key border-2 border-dashed border-sap-300 px-3.5 text-md font-bold text-brand-forest hover:bg-accent-soft"
            >
              <Icon name="art-plus" size={12} />
              Add a file
            </button>
          </div>
        </div>
      </div>

      {bars.length > 0 && (
        <aside
          aria-label="How you're doing"
          className={cn(CARD, "flex flex-col gap-3.5 p-5.5")}
          data-testid="quiz-v2-practice-scores"
        >
          <span className={SECTION_LABEL}>Practice exam scores</span>
          <div
            role="img"
            aria-label={bars.map((b) => `Practice exam ${b.n} ${b.pct}%`).join(", ")}
            className="flex h-30 items-end gap-3.5 border-b-[1.5px] border-border-strong px-1.5"
          >
            {bars.map((bar) => (
              <div key={bar.n} className="flex flex-col items-center gap-1">
                <span className="text-sm font-bold">{bar.pct}%</span>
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
            <span className="text-lg font-bold text-sap-800" data-testid="quiz-v2-practice-trend">
              {trend}
            </span>
          )}
        </aside>
      )}
    </div>
  );
}
