"use client";

/**
 * The Quizzes page's lower half: "Your scores" (the chart beside the green
 * block), the quiz left unfinished, and "Past quizzes".
 *
 * Every number is one the session kept when it ended (`GET /history`). A quiz
 * that kept no score has no ring arc and no bar, never 0%; one that recorded
 * no mastery move has no chip, never "+0".
 */

import React from "react";
import { useRouter } from "next/navigation";

import { Icon } from "@/components/Icon";
import { Skeleton } from "@/components/Skeleton";
import { HubResumeCard } from "@/components/study/HubResumeCard";
import { scoreColor } from "@/components/study/studyModel";
import {
  BarChartTile,
  DashedAddRow,
  ListRow,
  ListRows,
  ListSection,
  RingBadge,
  RowChip,
} from "@/components/study/shell/ListParts";
import { Button } from "@/components/ui/Button";
import { Menu, MenuContent, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "@/components/ui/Menu";
import { historyTitle } from "@/lib/quizV2/history";
import type { QuizV2HistoryRow, QuizV2Resumable } from "@/lib/quizV2/types";

import { pausedAt, pausedLabel } from "../QuizV2ResumeRail";
import {
  SORTS,
  changeLabel,
  pastRow,
  scoreBars,
  scoresFootnote,
  scoresNote,
  sortRows,
  type SortKey,
} from "./quizListModel";

// ── Your scores ─────────────────────────────────────────────────────────────

export function ScoresTile({ history, readAt, loading }: { history: QuizV2HistoryRow[]; readAt: Date; loading: boolean }) {
  const bars = scoreBars(history, readAt);
  return (
    <BarChartTile
      label="Your scores"
      note={scoresNote(bars.length)}
      bars={bars}
      max={100}
      footnote={bars.length > 0 ? scoresFootnote(bars) : null}
      testId="quiz-v2-scores"
      empty={
        loading ? (
          <Skeleton width="60%" height={14} />
        ) : (
          <span data-testid="quiz-v2-scores-empty">No scores yet. A quiz you finish shows its score here.</span>
        )
      }
    />
  );
}

// ── the quiz left unfinished ────────────────────────────────────────────────

export function ResumeQuiz({ found, readAt, hrefFor }: {
  found: QuizV2Resumable | null;
  readAt: Date;
  hrefFor: (sessionId: string) => string;
}) {
  const router = useRouter();
  const session = found?.session;
  const total = found?.progress?.total ?? 0;
  if (!session || total === 0) return null;
  const scope = historyTitle({ concepts: found?.concepts ?? [] });
  const own = session.title?.trim();
  return (
    <div data-testid="quiz-v2-history-resume">
      <HubResumeCard
        // The quiz's own title as it is; else "<scope> quiz", and with no
        // named concept, "Your quiz" (as the Study hub's card names it).
        title={own || (scope === "Your quiz" ? scope : `${scope} quiz`)}
        done={found?.progress?.answered ?? 0}
        total={total}
        pausedLabel={pausedLabel(pausedAt(session), readAt.getTime()) ?? undefined}
        onResume={() => router.push(hrefFor(session.id))}
      />
    </div>
  );
}

// ── Past quizzes ────────────────────────────────────────────────────────────

function SortMenu({ value, onChange }: { value: SortKey; onChange: (key: SortKey) => void }) {
  const current = SORTS.find((s) => s.key === value) ?? SORTS[0];
  return (
    <Menu>
      <MenuTrigger asChild>
        <Button size="sm" data-testid="quiz-v2-history-sort" aria-label={`Sort: ${current.label}`} className="gap-1.5">
          {current.label}
          <Icon name="chevron-down" size={12} />
        </Button>
      </MenuTrigger>
      <MenuContent label="Sort past quizzes" align="end">
        <MenuRadioGroup value={value} onValueChange={(key) => onChange(key as SortKey)}>
          {SORTS.map((s) => (
            <MenuRadioItem key={s.key} value={s.key} check={<Icon name="check" size={14} />}
              data-testid={`quiz-v2-history-sort-${s.key}`}>
              {s.label}
            </MenuRadioItem>
          ))}
        </MenuRadioGroup>
      </MenuContent>
    </Menu>
  );
}

/** Three rows in outline while the list is read. */
function RowsLoading() {
  return (
    <div role="status" aria-label="Loading your quizzes" className="flex flex-col" data-testid="quiz-v2-history-loading">
      {["40%", "52%", "34%"].map((width) => (
        <div key={width} className="flex items-center gap-3.5 border-b border-border py-3">
          <Skeleton width={40} height={40} radius={999} />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <Skeleton width={width} height={14} />
            <Skeleton width={112} height={12} />
          </div>
        </div>
      ))}
    </div>
  );
}

export function PastQuizzes({ history, readAt, loading, hrefFor, onBuild }: {
  history: QuizV2HistoryRow[];
  readAt: Date;
  loading: boolean;
  /** Where a finished quiz's summary opens, keeping the way back here. */
  hrefFor: (sessionId: string) => string;
  /** "Build a quiz from chosen concepts": the Advanced panel, on its concept picker. */
  onBuild: () => void;
}) {
  const [sort, setSort] = React.useState<SortKey>("recent");
  const rows = sortRows(history.map((row) => pastRow(row, readAt)), sort);
  return (
    <ListSection
      label="Past quizzes"
      testId="quiz-v2-history"
      // The screen's hairline between the top row and the list.
      className="border-t border-border pt-4"
      control={rows.length > 1 ? <SortMenu value={sort} onChange={setSort} /> : null}
    >
      {loading && <RowsLoading />}
      {!loading && rows.length === 0 && (
        <p className="m-0 py-3 text-md text-text-muted" data-testid="quiz-v2-history-empty">
          No quizzes yet. A quiz you start shows here, with its score once you finish it.
        </p>
      )}
      <ListRows label="Past quizzes">
        {!loading &&
          rows.map((row) => (
            <ListRow
              key={row.id}
              testId={`quiz-v2-history-row-${row.id}`}
              ring={
                <span data-testid={row.score === null ? undefined : `quiz-v2-history-score-${row.id}`}>
                  {/* No score kept: an empty ring and a dash, never 0%. */}
                  <RingBadge
                    pct={row.score ?? 0}
                    text={row.score === null ? "–" : `${row.score}%`}
                    color={row.score === null ? "var(--border)" : scoreColor(row.score)}
                  />
                  {row.score !== null && <span className="sr-only">Score {row.score}%</span>}
                </span>
              }
              title={row.title}
              meta={row.meta}
              chip={row.change === null ? null : <RowChip tone={row.change > 0 ? "up" : "down"}>{changeLabel(row.change)}</RowChip>}
              action={{
                label: "Review answers",
                href: hrefFor(row.id),
                testId: `quiz-v2-history-review-${row.id}`,
                ariaLabel: `Review answers: ${row.title}`,
              }}
            />
          ))}
        <DashedAddRow label="Build a quiz from chosen concepts" onClick={onBuild} testId="quiz-v2-build" />
      </ListRows>
    </ListSection>
  );
}
