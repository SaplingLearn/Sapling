"use client";

/**
 * History: the quiz left unfinished first, then the finished ones.
 *
 * Every row is a link to the session's own page, which resumes an
 * unfinished quiz at its question and opens a finished one on its results.
 */

import React from "react";
import Link from "next/link";

import { Skeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/ui/EmptyState";

import type { HistoryLine, ResumeLine } from "./launcherModel";

/** How many finished quizzes show before "Show more". */
export const HISTORY_FOLD = 6;

const ROW =
  "flex items-center gap-4 px-5 py-3.5 text-text no-underline transition-colors duration-(--dur-fast) hover:bg-bg-subtle";

export interface HistoryListProps {
  loading: boolean;
  resume: ResumeLine | null;
  rows: HistoryLine[];
  /** Where a session opens, keeping the way back to this page. */
  hrefFor: (sessionId: string) => string;
}

export function HistoryList({ loading, resume, rows, hrefFor }: HistoryListProps) {
  const headingId = React.useId();
  const [all, setAll] = React.useState(false);
  const shown = all ? rows : rows.slice(0, HISTORY_FOLD);
  const empty = !loading && !resume && rows.length === 0;

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3" data-testid="quiz-v2-history">
      <h2 id={headingId} className="h-serif m-0 text-2xl text-text">
        History
      </h2>
      {loading ? (
        <div className="flex flex-col gap-2" aria-hidden="true" data-testid="quiz-v2-history-loading">
          <Skeleton height={52} radius="var(--r-md)" />
          <Skeleton height={52} radius="var(--r-md)" />
        </div>
      ) : empty ? (
        <EmptyState
          title="No quizzes yet"
          body="A quiz you start shows here, with its score once you finish it."
          testid="quiz-v2-history-empty"
        />
      ) : (
        <ul className="card m-0 flex list-none flex-col divide-y divide-border overflow-hidden p-0">
          {resume && (
            <li>
              <Link href={hrefFor(resume.id)} className={ROW} data-testid="quiz-v2-history-resume">
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-base font-semibold">{resume.title}</span>
                  <span className="text-sm text-text-muted">Unfinished · {resume.meta}</span>
                </span>
                <span className="btn btn--sm btn--primary shrink-0">Resume</span>
              </Link>
            </li>
          )}
          {shown.map((row) => (
            <li key={row.id}>
              <Link href={hrefFor(row.id)} className={ROW} data-testid={`quiz-v2-history-row-${row.id}`}>
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate text-base font-semibold">{row.title}</span>
                  {row.meta && <span className="text-sm text-text-muted">{row.meta}</span>}
                </span>
                {row.score && (
                  <span className="shrink-0 text-base font-semibold tabular-nums" data-testid={`quiz-v2-history-score-${row.id}`}>
                    {row.score}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {!loading && rows.length > HISTORY_FOLD && (
        <Button variant="link" className="self-start" onClick={() => setAll((v) => !v)} data-testid="quiz-v2-history-more">
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </Button>
      )}
    </section>
  );
}
