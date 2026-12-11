"use client";
/**
 * The Study sidebar, built like the Tutor's (learn/tutor/TutorSidebar.tsx, the
 * shared surfaces in learn/tutor/sidebarStyle.ts): a panel flush at the page's
 * left edge whose head stays put ("Study" and its hide button, the course,
 * "Add an exam or quiz") over the lists, which scroll alone, and the day's
 * goal at the foot.
 *
 * The lists say what the page can be about. "All concepts" is the whole
 * course; under it the course's exams, then its quizzes and homework
 * (./sidebarModel.ts decides the grouping). The selected row is the hub's
 * `st.exam`: the readiness block, Up Next and the concept list all follow it.
 * "Add an exam or quiz" opens the dates editor on a new row; "Edit dates", on
 * the first dated list's head, opens it on the dates as they are.
 *
 * Homework is listed with its date but does not select (the page cannot be
 * scoped to it), so it is plain text, not a control.
 *
 * Where it sits (beside the main column, or a phone's drawer), hiding it and
 * the goal's dialog are the frame's (./shell/StudyFrame.tsx): `SidebarChrome`.
 */
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import type { StudyDaily } from "@/lib/studyApi";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import { Icon } from "../Icon";
import { GLYPH_BUTTON } from "../learn/tutor/glyphButton";
import { SectionAction } from "../learn/tutor/SectionAction";
import { SECTION_LABEL } from "../learn/tutor/sectionLabel";
import { SIDEBAR_HEAD, SIDEBAR_LISTS, SIDEBAR_PANEL, SIDEBAR_ROW, SIDEBAR_SECTION, SIDEBAR_TITLE_ROW } from "../learn/tutor/sidebarStyle";
import { SidebarGlyph } from "../learn/tutor/TutorIcons";
import { CoursePicker } from "./CoursePicker";
import { ALL_TAB } from "./hubModel";
import { SidebarGoal } from "./SidebarGoal";
import type { SidebarGroups, SidebarRow } from "./sidebarModel";
import s from "./StudyHub.module.css";

const ROW = cn(SIDEBAR_ROW, "items-center");
/** A homework row: a row's look, nothing to press. */
const STATIC_ROW = cn(ROW, "cursor-default hover:bg-transparent hover:text-text-dim");

/** A row's words: its title over its sub line, and its figure at the end. */
function RowFace({ title, sub, pct }: { title: string; sub: string; pct: number | null }) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="truncate text-text">{title}</span>
        <span className="truncate text-sm font-normal text-text-muted">{sub}</span>
      </span>
      {pct !== null && <span className="shrink-0 text-sm font-semibold text-text-dim">{pct}%</span>}
    </>
  );
}

/** A row that scopes the page: a button, `aria-current` while it is the one selected. */
function SelectRow({ id, title, sub, pct, on, onSelect }: {
  id: string; title: string; sub: string; pct: number | null; on: boolean; onSelect: (id: string) => void;
}) {
  return (
    <button type="button" data-testid={`study-scope-${id}`} aria-current={on ? "true" : undefined} onClick={() => onSelect(id)} className={ROW}>
      <RowFace title={title} sub={sub} pct={pct} />
    </button>
  );
}

function Group({ label, rows, selectedId, onSelect, action }: {
  label: string; rows: SidebarRow[]; selectedId: string; onSelect: (id: string) => void;
  /** On the head's right ("Edit dates"). */
  action?: React.ReactNode;
}) {
  const headId = React.useId();
  if (rows.length === 0) return null;
  return (
    <div className={SIDEBAR_SECTION}>
      <div className="flex items-center justify-between gap-2 px-2 pb-1">
        <span id={headId} className={SECTION_LABEL}>{label}</span>
        {action}
      </div>
      <ul aria-labelledby={headId} className="m-0 flex list-none flex-col gap-0.5 p-0">
        {rows.map(row => (
          <li key={row.id}>
            {row.selectable
              ? <SelectRow id={row.id} title={row.title} sub={row.sub} pct={row.pct} on={row.id === selectedId} onSelect={onSelect} />
              : <div data-testid={`study-dated-${row.id}`} className={STATIC_ROW}><RowFace title={row.title} sub={row.sub} pct={row.pct} /></div>}
          </li>
        ))}
      </ul>
    </div>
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

/** What the frame gives the sidebar (./shell/StudyFrame.tsx). */
export interface SidebarChrome {
  /** Beside the main column, where "Study" is the page's h1; or in a phone's
   *  drawer, a dialog of its own, where it is an h2. */
  placement: "inline" | "drawer";
  onHide: () => void;
  /** Opens the daily goal's dialog. */
  onOpenGoal: () => void;
}

/** The head: "Study" and its hide button (the Tutor's), then the sidebar's own
 *  controls. `titleAs`: the title's element (a skeleton's is a plain `div`). */
export function SidebarHead({ titleAs: Title, onHide, children }: { titleAs: "h1" | "h2" | "div"; onHide: () => void; children: React.ReactNode }) {
  return (
    <div className={SIDEBAR_HEAD}>
      <div className={SIDEBAR_TITLE_ROW}>
        <Title aria-hidden={Title === "div" || undefined} className="h-serif m-0 text-2xl font-medium tracking-[-0.01em]">Study</Title>
        <button type="button" onClick={onHide} aria-label="Hide study sidebar" data-testid="study-sidebar-hide" className={cn(GLYPH_BUTTON, "size-7.5")}>
          <SidebarGlyph />
        </button>
      </div>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  );
}

export function StudySidebar({ chrome, ...props }: StudySidebarProps & { chrome: SidebarChrome }) {
  const { courses, courseId, onPickCourse, courseNote, groups, selectedId, onSelect, onAdd, onManage, allLabel, daily } = props;
  const on = selectedId ?? ALL_TAB;
  const { count, pct } = groups.all;
  // "Edit dates" sits on the first dated list's head.
  const edit = onManage && <SectionAction label="Edit dates" onClick={onManage} testId="study-edit-dates" />;
  const examsFirst = groups.exams.length > 0;
  return (
    <nav aria-label="Study" data-testid="study-sidebar" className={SIDEBAR_PANEL}>
      <SidebarHead titleAs={chrome.placement === "inline" ? "h1" : "h2"} onHide={chrome.onHide}>
        <CoursePicker courses={courses} value={courseId} onChange={onPickCourse} meta={courseNote} allLabel={allLabel} stacked />
      </SidebarHead>
      <div className={SIDEBAR_LISTS}>
        {/* Re-keyed on the course, so a course change turns the list over with the page. */}
        <nav key={courseId} aria-label="What you are studying for" className={cn(s.paneEnter, "flex flex-col gap-4.5")}>
          <ul className="m-0 list-none p-0">
            <li>
              <SelectRow id={ALL_TAB} title="All concepts" sub={`${count} ${count === 1 ? "concept" : "concepts"}`} pct={pct} on={on === ALL_TAB} onSelect={onSelect} />
            </li>
          </ul>
          <Group label="Exams" rows={groups.exams} selectedId={on} onSelect={onSelect} action={examsFirst ? edit : undefined} />
          <Group label="Quizzes and homework" rows={groups.other} selectedId={on} onSelect={onSelect} action={examsFirst ? undefined : edit} />
        </nav>
        {/* Under every list (owner, 2026-12-10), where a new row will land. */}
        {onAdd && (
          <Button data-testid="study-side-add" size="sm" className="justify-center" onClick={onAdd}>
            <Icon name="plus" size={13} /> Add an exam or quiz
          </Button>
        )}
      </div>
      <SidebarGoal daily={daily} onOpen={chrome.onOpenGoal} />
    </nav>
  );
}
