"use client";
/**
 * The Study sidebar (design "Direction A"), in the Tutor's frame
 * (learn/tutor/TutorSidebar.tsx, the shared surfaces in learn/tutor/
 * sidebarStyle.ts): a panel flush at the page's left edge whose head stays put
 * ("Study" and its hide button, the course) over the lists, which scroll alone,
 * and the day's goal at the foot.
 *
 * The lists say what the page can be about. "All concepts" is the whole
 * course, "4 of 10" of its concepts ready; under it "Exams", every exam and
 * quiz with how many of its linked concepts are ready, then "Homework due",
 * the homework still ahead (./sidebarModel.ts decides the grouping). The
 * selected row is the hub's `st.exam`, raised: the hero, "Do this next" and
 * the concept list all follow it. Homework is plain text, not a control: the
 * page cannot be scoped to it. Under the lists, "Add an exam or quiz" opens the
 * dates editor on a new row and "Edit dates" on the dates as they are.
 *
 * Where it sits (beside the main column, or a phone's drawer), hiding it and
 * the goal's dialog are the frame's (./shell/StudyFrame.tsx): `SidebarChrome`.
 */
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import type { StudyDaily } from "@/lib/studyApi";
import { cn } from "@/lib/cn";
import { GLYPH_BUTTON } from "../learn/tutor/glyphButton";
import { SectionAction } from "../learn/tutor/SectionAction";
import { SIDEBAR_HEAD, SIDEBAR_LISTS, SIDEBAR_PANEL, SIDEBAR_ROW, SIDEBAR_SECTION, SIDEBAR_TITLE_ROW } from "../learn/tutor/sidebarStyle";
import { HomeworkGlyph, PlusGlyph } from "./HubIcons";
import { SidebarGlyph } from "../learn/tutor/TutorIcons";
import { CoursePicker } from "./CoursePicker";
import { ALL_TAB } from "./hubModel";
import { SidebarGoal } from "./SidebarGoal";
import type { SidebarGroups, SidebarRow } from "./sidebarModel";
import type { ReadyCount } from "./studyModel";
import s from "./StudyHub.module.css";

/** A scope row: the Tutor's, 44px tall (design "Direction A"). The selected
 *  one stays raised as the Tutor's is (aria-current), never filled green: the
 *  two sidebars are one design (StudyShell.test pins it). */
const ROW = cn(SIDEBAR_ROW, "min-h-11 items-center rounded-md px-3 py-1.5");
const GROUP_LABEL = "px-3 text-sm font-semibold text-text-muted";

/** A row's words: its title over its sub line, and "3 of 7" ready at the end. */
function RowFace({ title, sub, count }: { title: string; sub: string; count: ReadyCount | null }) {
  return (
    <>
      <span className="flex min-w-0 flex-1 flex-col gap-px">
        <span className={"truncate text-base text-text"}>{title}</span>
        <span className={"truncate text-sm font-normal text-text-muted"}>{sub}</span>
      </span>
      {count && <span className={"shrink-0 text-md text-text-dim"}>{count.ready} of {count.total}</span>}
    </>
  );
}

/** A row that scopes the page: a button, `aria-current` while it is the one selected. */
function SelectRow({ id, title, sub, count, on, onSelect }: {
  id: string; title: string; sub: string; count: ReadyCount | null; on: boolean; onSelect: (id: string) => void;
}) {
  return (
    <button type="button" data-testid={`study-scope-${id}`} aria-current={on ? "true" : undefined} onClick={() => onSelect(id)} className={ROW}>
      <RowFace title={title} sub={sub} count={count} />
    </button>
  );
}

function Exams({ rows, selectedId, onSelect }: { rows: SidebarRow[]; selectedId: string; onSelect: (id: string) => void }) {
  const headId = React.useId();
  if (rows.length === 0) return null;
  return (
    <div className={SIDEBAR_SECTION}>
      <span id={headId} className={cn(GROUP_LABEL, "pb-1")}>Exams</span>
      <ul aria-labelledby={headId} className="m-0 flex list-none flex-col gap-0.5 p-0">
        {rows.map(row => (
          <li key={row.id}>
            <SelectRow id={row.id} title={row.title} sub={row.sub} count={row.count} on={row.id === selectedId} onSelect={onSelect} />
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Homework still ahead, as plain text: the page cannot be scoped to it. */
function Homework({ rows }: { rows: SidebarRow[] }) {
  const headId = React.useId();
  if (rows.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5 px-3">
      <span id={headId} className="text-sm font-semibold text-text-muted">Homework due</span>
      <ul aria-labelledby={headId} className="m-0 flex list-none flex-col gap-1.5 p-0">
        {rows.map(row => (
          <li key={row.id} data-testid={`study-dated-${row.id}`} className="flex items-center gap-2 text-md text-text-dim">
            <HomeworkGlyph size={16} />
            <span className="min-w-0 truncate">{row.title} · {row.sub}</span>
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
        <Title aria-hidden={Title === "div" || undefined} className="m-0 font-serif text-6xl leading-none font-semibold">Study</Title>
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
  const { concepts, count } = groups.all;
  // "Edit dates" only when there are dates to edit; adding the first is Add's.
  const manage = groups.exams.length + groups.homework.length > 0 ? onManage : undefined;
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
              <SelectRow id={ALL_TAB} title="All concepts" sub={`${concepts} ${concepts === 1 ? "concept" : "concepts"}`} count={count} on={on === ALL_TAB} onSelect={onSelect} />
            </li>
          </ul>
          <Exams rows={groups.exams} selectedId={on} onSelect={onSelect} />
          <Homework rows={groups.homework} />
        </nav>
        {/* Under every list (owner, 2026-12-10), where a new row will land;
            "Edit dates" beside it opens the editor on the dates as they are. */}
        {(onAdd || manage) && (
          <div className="flex items-center gap-3">
            {onAdd && (
              <button type="button" data-testid="study-side-add" onClick={onAdd}
                className="flex h-10 min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border-strong bg-transparent text-md text-text-dim transition-colors hover:bg-bg-soft hover:text-text">
                <PlusGlyph size={16} /> Add an exam or quiz
              </button>
            )}
            {manage && <SectionAction label="Edit dates" onClick={manage} testId="study-edit-dates" className="shrink-0" />}
          </div>
        )}
      </div>
      <SidebarGoal daily={daily} onOpen={chrome.onOpenGoal} />
    </nav>
  );
}
