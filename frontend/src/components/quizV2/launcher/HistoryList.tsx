"use client";

/**
 * History: the quiz left unfinished first, then the finished ones. Pointing
 * at a row lights the concepts it covered on the concept map.
 *
 * Every row is a link to the session's own page, which resumes an
 * unfinished quiz at its question and opens a finished one on its results.
 * A row is drawn as the Study hub's Recent Activity draws one: what the quiz
 * was on, a muted line under it, and its result at the end.
 */

import React from "react";
import Link from "next/link";

import { Skeleton } from "@/components/Skeleton";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { EmptyState } from "@/components/ui/EmptyState";
import { cn } from "@/lib/cn";

import { HomeCard } from "./homeKit";
import type { HistoryLine, ResumeLine } from "./launcherModel";

/** How many finished quizzes show before "Show all". */
export const HISTORY_FOLD = 6;

/** The rows run to the card's edges, so a row's hover does too; their text
 *  keeps the card's inset. The list is the card's last part unless "Show
 *  all" follows it, and then a rule closes it. */
const LIST = "-mx-5 my-0 flex list-none flex-col divide-y divide-border border-t border-border p-0";
const LIST_LAST = "-mb-5";
const LIST_FOLDED = "border-b";
const ROW =
  "flex items-center gap-4 px-5 py-3 text-text no-underline transition-colors duration-(--dur-fast) hover:bg-bg-subtle focus-visible:bg-bg-subtle";
const TITLE = "truncate text-md font-semibold";
const META = "truncate text-sm text-text-muted";
const RESULT = "shrink-0 text-md font-semibold tabular-nums";

/** What a row stands for while the student points at it: its concepts, and
 *  how the map names them. */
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
  className?: string;
}

export function HistoryList({ loading, resume, rows, hrefFor, onPreview, className }: HistoryListProps) {
  const [all, setAll] = React.useState(false);
  const shown = all ? rows : rows.slice(0, HISTORY_FOLD);
  const folds = !loading && rows.length > HISTORY_FOLD;

  if (!loading && !resume && rows.length === 0) {
    return (
      // The empty state is the tile, on the cards' paper as the Study guides
      // home's is: it brings its own space above and below, and its title
      // is the tile's.
      <section aria-label="History" className={cn("card min-w-0 px-5", className)} data-testid="quiz-v2-history">
        <EmptyState
          title="No quizzes yet"
          body="A quiz you start shows here, with its score once you finish it."
          testid="quiz-v2-history-empty"
        />
      </section>
    );
  }

  return (
    <HomeCard
      title="History"
      aria-busy={loading || undefined}
      // Clipped, so the last row's hover follows the card's corners.
      className={cn("overflow-hidden", className)}
      testid="quiz-v2-history"
    >
      {loading ? (
        <HistoryLoading />
      ) : (
        <ul className={cn(LIST, folds ? LIST_FOLDED : LIST_LAST)}>
          {resume && (
            <li>
              <Link
                href={hrefFor(resume.id)}
                className={ROW}
                data-testid="quiz-v2-history-resume"
                {...previewProps(onPreview, { ids: resume.conceptIds, label: "Unfinished quiz" })}
              >
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={TITLE}>{resume.title}</span>
                  <span className={META}>{resume.meta}</span>
                </span>
                <Chip variant="warn" className="shrink-0">
                  In progress
                </Chip>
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
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className={TITLE}>{row.title}</span>
                  {row.meta && <span className={META}>{row.meta}</span>}
                </span>
                {/* A session that kept no score shows none, never 0%. */}
                {row.score && (
                  <span className={RESULT} data-testid={`quiz-v2-history-score-${row.id}`}>
                    {row.score}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
      {folds && (
        <Button variant="link" className="self-start" onClick={() => setAll((v) => !v)} data-testid="quiz-v2-history-more">
          {all ? "Show fewer" : `Show all ${rows.length}`}
        </Button>
      )}
    </HomeCard>
  );
}

/** Three rows in outline while the list is read: a title over a muted line,
 *  and a result at the end. */
function HistoryLoading() {
  return (
    <div
      role="status"
      aria-label="Loading your quizzes"
      className={cn(LIST, LIST_LAST)}
      data-testid="quiz-v2-history-loading"
    >
      {["40%", "52%", "34%"].map((width) => (
        <div key={width} className="flex items-center gap-4 px-5 py-3">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5 py-1">
            <Skeleton width={width} height={14} />
            <Skeleton width={112} height={12} />
          </div>
          <Skeleton width={36} height={14} />
        </div>
      ))}
    </div>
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
