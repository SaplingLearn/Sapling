"use client";
import React, { useMemo } from "react";
import type { EnrolledCourse } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import { Icon } from "../../Icon";
import { NewSessionGlyph, SidebarGlyph } from "./TutorIcons";
import { courseColor, dotColor, sessionTitle, type TutorSessionRow } from "./sessions";
import { HandoffLink } from "@/components/ui/HandoffLink";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { SidebarSessionRow } from "./SidebarSessionRow";

/** How many recents the sidebar lists (the search reaches the rest). */
const RECENTS_LIMIT = 12;

/** A sidebar row (Chat.dc.html `.x-siderow`): 34px, the current one raised. */
const ROW = "flex h-8.5 w-full items-center gap-2.25 rounded-sm border border-transparent bg-transparent px-2 text-left font-sans text-md text-text-dim transition-colors hover:bg-bg-soft hover:text-text aria-[current=true]:border-border aria-[current=true]:bg-bg-panel aria-[current=true]:font-semibold aria-[current=true]:text-text aria-[current=true]:shadow-sm";
const ROW_TEXT = "min-w-0 flex-1 truncate";
const SECTION = "flex flex-col gap-0.5";
const SECTION_LABEL = "label-micro px-2.25 pb-1";

/**
 * The Tutor's own sidebar (Chat.dc.html): New session, a session search, the
 * student's courses and their recent sessions, and Review at its foot. Open
 * sessions of the course on screen keep the `loop-session-<id>` test ids the
 * picker strip had.
 */
export function TutorSidebar({
  courses,
  courseId,
  sessions,
  currentSessionId,
  currentCourseView,
  query,
  setQuery,
  newDisabled,
  showNew,
  onNew,
  onCourse,
  onOpen,
  onRename,
  onDelete,
  onHide,
  onRetryRecent,
  dueCount = null,
  dueHref = null,
}: {
  courses: EnrolledCourse[] | null;
  courseId: string | null;
  sessions: TutorSessionRow[];
  currentSessionId: string | null;
  /** The course page on screen (its row is marked current). */
  currentCourseView: string | null;
  query: string;
  setQuery: (q: string) => void;
  newDisabled: boolean;
  /** False on a phone, where the TopBar carries New session. */
  showNew: boolean;
  onNew: () => void;
  onCourse: (courseId: string) => void;
  onOpen: (row: TutorSessionRow) => void;
  /** Rename and delete a recent (#866 K31); absent, its rows have neither. */
  onRename?: (row: TutorSessionRow, topic: string) => void;
  onDelete?: (row: TutorSessionRow) => void;
  onHide: () => void;
  /** Present when the recents failed to load: they say so, never "None yet". */
  onRetryRecent?: (() => void) | null;
  /** The sidebar's Review, with the review queue's count. */
  dueCount?: number | null;
  /** Where Review goes; null while `hide_study` hides Study. */
  dueHref?: string | null;
}) {
  const byId = useMemo(() => new Map((courses ?? []).map((c, i) => [c.course_id, { c, i }])), [courses]);
  const q = query.trim().toLowerCase();
  const shown = sessions
    .filter((s) => !q || sessionTitle(s, byId.get(s.courseId ?? "")?.c).toLowerCase().includes(q))
    .slice(0, RECENTS_LIMIT);
  const hasOpenHere = sessions.some((s) => s.open && s.courseId === courseId);

  return (
    <nav aria-label="Tutor sessions" data-testid="tutor-sidebar"
      className="flex w-58 min-w-0 shrink-0 flex-col overflow-hidden border-r border-r-border bg-bg-subtle">
      {/* The head (title, New session, search) stays put; only the lists scroll (PR #866 review). */}
      <div className="flex shrink-0 flex-col gap-2.5 px-6 pt-6 pb-4.5">
          <div className="mb-3 flex items-center justify-between pl-2.25">
            <h2 className="h-serif m-0 text-2xl font-medium">Tutor</h2>
            <button type="button" onClick={onHide} aria-label="Hide tutor sidebar" data-testid="tutor-sidebar-hide"
              className="inline-grid size-7.5 shrink-0 cursor-pointer place-items-center rounded-sm border border-transparent bg-transparent text-text-dim transition-colors hover:bg-bg-soft hover:text-text">
              <SidebarGlyph />
            </button>
          </div>
          {showNew && (
            <Button data-testid="loop-new-session" variant="primary" className="w-full justify-center" onClick={onNew} disabled={newDisabled}>
              <NewSessionGlyph /> New session
            </Button>
          )}
          <label className="flex h-9 cursor-text items-center gap-2 rounded-md border border-border-strong bg-bg-panel pr-1.5 pl-3 text-text-muted transition-[border-color,box-shadow] focus-within:border-accent focus-within:shadow-[0_0_0_3px_var(--color-focus-halo)]">
            <Icon name="search" size={14} />
            <input type="search" data-testid="tutor-session-search" placeholder="Search sessions" aria-label="Search sessions"
              value={query} onChange={(e) => setQuery(e.target.value)}
              className="w-0 min-w-0 flex-1 border-0 bg-transparent font-sans text-md text-text outline-none [&::-webkit-search-cancel-button]:hidden" />
          </label>
      </div>
      {/* Only the lists scroll; their last rows fade out at the bottom edge, so a
          long list reads as one that goes on rather than one cut off mid-row. */}
      <div className="flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto px-6 pb-6 [mask-image:linear-gradient(to_bottom,black_calc(100%-var(--spacing)*8),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
        {courses && courses.length > 0 && (
          <div className={SECTION}>
            <span className={SECTION_LABEL}>Courses</span>
            {courses.map((c, i) => (
              <button key={c.course_id} type="button" data-testid={`tutor-course-${c.course_id}`} className={ROW}
                aria-current={currentCourseView === c.course_id ? "true" : undefined} onClick={() => onCourse(c.course_id)}>
                <span className="size-2.25 shrink-0 rounded-full bg-(--dot)" style={dotColor(courseColor(c, i))} aria-hidden />
                {c.course_code && <span className="shrink-0 text-sm font-semibold text-text">{c.course_code}</span>}
                <span className={ROW_TEXT}>{c.nickname || c.course_name}</span>
              </button>
            ))}
          </div>
        )}

        <div className={SECTION}>
          <span className={SECTION_LABEL}>Recents</span>
          {/* a list only while it lists something (spec §13 A135) */}
          <div data-testid="loop-session-picker">
          {shown.length > 0 && <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
            {shown.map((s) => {
              const title = sessionTitle(s, byId.get(s.courseId ?? "")?.c);
              const current = s.id === currentSessionId;
              // The picker's ids, kept for the open sessions of this course.
              const testId = s.open && s.courseId === courseId ? `loop-session-${s.id}` : `tutor-recent-${s.id}`;
              const open = (
                <button type="button" data-testid={testId} aria-current={current ? "true" : undefined}
                  className={cn(ROW, onRename && onDelete && "group-hover/row:pr-15 group-focus-within/row:pr-15")}
                  title={current ? "Current session" : s.open ? `Resume “${title}”` : `Open “${title}” (wrapped up)`}
                  onClick={() => { if (!current) onOpen(s); }}>
                  <span aria-hidden className={cn("box-border size-1.75 shrink-0 rounded-full border-[1.5px] border-border-strong", current && "border-accent bg-accent")} />
                  <span className={ROW_TEXT}>{title}</span>
                  <span className="sr-only">{s.open ? "in progress" : "wrapped up"}</span>
                </button>
              );
              return (
                <li key={s.id}>
                  {onRename && onDelete
                    ? <SidebarSessionRow row={s} title={title} onRename={onRename} onDelete={onDelete}>{open}</SidebarSessionRow>
                    : open}
                </li>
              );
            })}
          </ul>}
          {shown.length === 0 && !onRetryRecent && (q || !hasOpenHere) && (
            <div className="px-2 py-1 text-sm text-text-muted">{q ? "No sessions match." : "None yet"}</div>
          )}
          </div>
          {onRetryRecent && (
            <div role="status" data-testid="tutor-recents-error" className="px-2 py-1 text-sm text-text-muted">
              Couldn&apos;t load your past sessions.{" "}
              <button type="button" className="cursor-pointer border-0 bg-transparent p-0 text-sm text-accent underline" onClick={onRetryRecent}>Try again</button>
            </div>
          )}
        </div>

      </div>
      {/* Review stays at the foot of the sidebar, under the scrolling lists. */}
      {dueHref && (
        <div className="shrink-0 border-t border-border px-6 pt-2.5 pb-4">
          <HandoffLink variant="plain" href={dueHref} testId="tutor-side-review" className={cn(ROW, "no-underline")}>
            <Icon name="book" size={15} />
            <span className={ROW_TEXT}>{LEARNING_COPY.review}</span>
            {(dueCount ?? 0) > 0 && (
              <span data-testid="tutor-side-review-count"
                className="inline-grid h-5 min-w-5 place-items-center rounded-full bg-brand-forest px-1.5 text-sm font-semibold text-accent-fg">
                {dueCount}<span className="sr-only"> due</span>
              </span>
            )}
          </HandoffLink>
        </div>
      )}
    </nav>
  );
}
