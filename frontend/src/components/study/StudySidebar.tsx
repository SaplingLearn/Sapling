"use client";
/**
 * The Study sidebar: the page's title and course, then what the page can be
 * about. "All concepts" is the whole course; under it the course's exams, then
 * its quizzes and homework (./sidebarModel.ts decides the grouping). The
 * selected row is the hub's `st.exam`: the readiness block, Up Next and the
 * concept list all follow it. A dashed button opens the dates editor on a new
 * row ("Edit dates" under it opens it on the dates as they are, to change or
 * remove one), and the day's goal sits at the foot.
 *
 * It replaced the exam tabs and the deadlines bell: every dated item the bell
 * listed is a row here. Homework is listed with its date but does not select
 * (the page cannot be scoped to it), so it is plain text, not a control.
 */
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import type { StudyDaily } from "@/lib/studyApi";
import { cn } from "@/lib/cn";
import { CoursePicker } from "./CoursePicker";
import { ALL_TAB } from "./hubModel";
import { SidebarGoal } from "./SidebarGoal";
import type { SidebarGroups, SidebarRow } from "./sidebarModel";
import s from "./StudyHub.module.css";

const ROW = "flex w-full min-w-0 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-left";
const GROUP_HEAD = "m-0 px-2.5 pt-3.5 pb-1 text-sm font-semibold text-text-muted";

/** A row's words: its title over its sub line, and its figure at the end. */
function RowFace({ title, sub, pct, on }: { title: string; sub: string; pct: number | null; on: boolean }) {
  return (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold leading-[1.3]">{title}</span>
        <span className={cn("block truncate text-xs", on ? "text-white/85" : "text-text-muted")}>{sub}</span>
      </span>
      {pct !== null && <span className={cn("shrink-0 text-sm font-semibold", on ? "text-white" : "text-text-dim")}>{pct}%</span>}
    </>
  );
}

/** A row that scopes the page: a button, `aria-current` while it is the one selected. */
function SelectRow({ id, title, sub, pct, on, onSelect }: {
  id: string; title: string; sub: string; pct: number | null; on: boolean; onSelect: (id: string) => void;
}) {
  return (
    <button type="button" data-testid={`study-scope-${id}`} aria-current={on ? "true" : undefined} onClick={() => onSelect(id)}
      className={cn(ROW, "cursor-pointer border-0 transition-colors duration-(--dur-fast)", on ? "bg-brand-forest text-white" : "bg-transparent text-text hover:bg-bg-subtle")}>
      <RowFace title={title} sub={sub} pct={pct} on={on} />
    </button>
  );
}

function Group({ label, rows, selectedId, onSelect }: { label: string; rows: SidebarRow[]; selectedId: string; onSelect: (id: string) => void }) {
  const headId = React.useId();
  if (rows.length === 0) return null;
  return (
    <>
      <h2 id={headId} className={GROUP_HEAD}>{label}</h2>
      <ul aria-labelledby={headId} className="m-0 flex list-none flex-col gap-0.5 p-0">
        {rows.map(row => (
          <li key={row.id}>
            {row.selectable
              ? <SelectRow id={row.id} title={row.title} sub={row.sub} pct={row.pct} on={row.id === selectedId} onSelect={onSelect} />
              : <div data-testid={`study-dated-${row.id}`} className={cn(ROW, "text-text")}><RowFace title={row.title} sub={row.sub} pct={row.pct} on={false} /></div>}
          </li>
        ))}
      </ul>
    </>
  );
}

/** The 11px plus of the sidebar's dashed button (and the list pages' dashed rows). */
export function PlusIcon() {
  return (
    <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
      <path d="M6 1.5v9M1.5 6h9" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" fill="none" />
    </svg>
  );
}

export interface StudySidebarProps {
  courses: EnrolledCourse[];
  courseId: string;
  onPickCourse: (courseId: string) => void;
  /** A short note on a course's row in the picker's menu ("2 upcoming"). */
  courseNote: (course: EnrolledCourse) => string | null;
  groups: SidebarGroups;
  /** The selected exam or quiz; null is "All concepts". */
  selectedId: string | null;
  /** A row's id, or `ALL_TAB` for "All concepts". */
  onSelect: (id: string) => void;
  /** Opens the dates editor on a new row; without it there is no add button
   *  (a list page on every course has no one course to add a date to). */
  onAdd?: () => void;
  /** Opens the dates editor on the course's dates as they are. */
  onManage?: () => void;
  /** The course picker's "every course" row (value `ALL_COURSES`), for a
   *  list page that can show every course at once (the quiz home). */
  allLabel?: string;
  daily: StudyDaily | null;
  onSaveGoal: (minutes: number) => Promise<boolean>;
}

export function StudySidebar({ courses, courseId, onPickCourse, courseNote, groups, selectedId, onSelect, onAdd, onManage, allLabel, daily, onSaveGoal }: StudySidebarProps) {
  const on = selectedId ?? ALL_TAB;
  const { count, pct } = groups.all;
  const dated = groups.exams.length + groups.other.length > 0;
  return (
    // Its own column, past a hairline, once the hub is wide enough (StudyHub.tsx's
    // container); above the rest, full width, on a narrow one.
    <div data-testid="study-sidebar" className="flex min-w-0 flex-col gap-0.5 @4xl/hub:w-62 @4xl/hub:shrink-0 @4xl/hub:border-r @4xl/hub:border-border @4xl/hub:pt-1.5 @4xl/hub:pr-6">
      <h1 className="h-serif m-0 mb-3 text-5xl tracking-[-0.02em] text-text @4xl/hub:text-6xl">Study</h1>
      <div className="mb-3.5">
        <CoursePicker courses={courses} value={courseId} onChange={onPickCourse} meta={courseNote} allLabel={allLabel} fullWidth />
      </div>
      {/* Re-keyed on the course, so a course change turns the list over with the page. */}
      <nav key={courseId} aria-label="What you are studying for" className={cn(s.paneEnter, "flex flex-col gap-0.5")}>
        <ul className="m-0 list-none p-0">
          <li>
            <SelectRow id={ALL_TAB} title="All concepts" sub={`${count} ${count === 1 ? "concept" : "concepts"}`} pct={pct} on={on === ALL_TAB} onSelect={onSelect} />
          </li>
        </ul>
        <Group label="Exams" rows={groups.exams} selectedId={on} onSelect={onSelect} />
        <Group label="Quizzes and homework" rows={groups.other} selectedId={on} onSelect={onSelect} />
      </nav>
      {onAdd && (
        <button type="button" onClick={onAdd}
          className="mt-3 flex h-8 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border-strong bg-transparent text-sm font-semibold text-text-dim transition-colors duration-(--dur-fast) hover:border-brand-forest hover:bg-sap-50 hover:text-brand-forest">
          <PlusIcon />
          Add an exam or quiz
        </button>
      )}
      {dated && onManage && (
        <button type="button" onClick={onManage}
          className="mt-1 h-7 cursor-pointer self-center rounded-sm border-0 bg-transparent px-2 text-sm font-semibold text-text-muted transition-colors duration-(--dur-fast) hover:bg-bg-subtle hover:text-text">
          Edit dates
        </button>
      )}
      <SidebarGoal daily={daily} onSave={onSaveGoal} />
    </div>
  );
}
