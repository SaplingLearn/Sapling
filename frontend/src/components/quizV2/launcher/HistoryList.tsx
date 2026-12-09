"use client";

/**
 * History: the quiz left unfinished first, then the finished ones. Pointing
 * at a row lights the concepts it covered on the concept map.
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

/** Title and concepts · date · score · action. The date drops out first. */
const ROW =
  "grid grid-cols-[minmax(0,1fr)_4.5rem_5rem] items-center gap-4 px-4 py-3 text-text no-underline transition-colors duration-(--dur-fast) hover:bg-bg-subtle focus-visible:bg-bg-subtle sm:grid-cols-[minmax(0,1fr)_7rem_4.5rem_5rem]";
const WHEN = "hidden text-md text-text-muted sm:block";
const SCORE = "text-right text-base font-semibold tabular-nums";
const ACTION = "justify-self-end text-md font-semibold text-brand-forest";

/** What a row stands for while the student points at it: its concepts, and
 *  how the map and the mastery card name them. */
export interface HistoryPreview {
  ids: string[];
  label: string;
}

export interface HistoryListProps {
  loading: boolean;
  resume: ResumeLine | null;
  rows: HistoryLine[];
  /** Where a session opens, keeping the way back to this page. */
  hrefFor: (sessionId: string) => string;
  /** The row pointed at (hover or keyboard focus), or null on leaving it. */
  onPreview?: (preview: HistoryPreview | null) => void;
}

export function HistoryList({ loading, resume, rows, hrefFor, onPreview }: HistoryListProps) {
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
              <Link
                href={hrefFor(resume.id)}
                className={ROW}
                data-testid="quiz-v2-history-resume"
                {...previewProps(onPreview, { ids: resume.conceptIds, label: "Unfinished quiz" })}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-base font-semibold">{resume.title}</span>
                    <span className="shrink-0 rounded-full bg-tool-quiz-soft px-2 py-0.5 text-xs font-semibold text-tool-quiz">
                      In progress
                    </span>
                  </span>
                  <span className="truncate text-sm text-text-muted">Unfinished · {resume.meta}</span>
                </span>
                <span className={WHEN} />
                <span className={SCORE}>{resume.progress}</span>
                <span className={ACTION}>Continue</span>
              </Link>
            </li>
          )}
          {shown.map((row) => (
            <li key={row.id}>
              <Link
                href={hrefFor(row.id)}
                className={ROW}
                data-testid={`quiz-v2-history-row-${row.id}`}
                {...previewProps(onPreview, {
                  ids: row.conceptIds,
                  label: row.when ? `${row.when} quiz` : "Past quiz",
                })}
              >
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-base font-semibold">{row.title}</span>
                  {row.meta && <span className="truncate text-sm text-text-muted">{row.meta}</span>}
                </span>
                <span className={WHEN}>{row.when}</span>
                <span className={SCORE} data-testid={row.score ? `quiz-v2-history-score-${row.id}` : undefined}>
                  {row.score || "–"}
                </span>
                <span className={ACTION}>Open</span>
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

/** Hover and keyboard focus both point at a row; leaving it lets go. */
function previewProps(
  onPreview: HistoryListProps["onPreview"],
  preview: HistoryPreview,
): Pick<React.HTMLAttributes<HTMLElement>, "onMouseEnter" | "onMouseLeave" | "onFocus" | "onBlur"> {
  if (!onPreview || preview.ids.length === 0) return {};
  const enter = () => onPreview(preview);
  const leave = () => onPreview(null);
  return { onMouseEnter: enter, onMouseLeave: leave, onFocus: enter, onBlur: leave };
}
