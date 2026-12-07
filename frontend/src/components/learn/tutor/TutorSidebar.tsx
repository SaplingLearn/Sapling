"use client";
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import type { Plan } from "@/lib/plans/types";
import { cn } from "@/lib/cn";
import { GLYPH_BUTTON } from "./glyphButton";
import { SearchField } from "@/components/ui/SearchField";
import { Icon } from "../../Icon";
import { ChatGlyph, NewSessionGlyph, PlanGlyph, SidebarGlyph } from "./TutorIcons";
import { courseColor, dotColor } from "./sessions";
import { SidebarSessionRow } from "./SidebarSessionRow";
import { SectionAction } from "./SectionAction";
import { SECTION_LABEL } from "./sectionLabel";
import { Button } from "@/components/ui";
import {
  chatSideWhen, planMarkOf, planProgressWords, rowCourseOf, sidebarChats, sidebarPlans, type RowCourse, type SidebarChat,
} from "./sidebarModel";

export type { SidebarChat } from "./sidebarModel";

/** A sidebar row (board 11 `.tz-row`): 34px, the current one raised. A course
 *  row centres its one line; a plan or chat row (`ROW_STACK`) sets its glyph
 *  and course dot on the title's first line (owner, 2026-12-05). */
const ROW_BASE = "flex min-h-8.5 w-full cursor-pointer gap-2.25 rounded-sm border border-transparent bg-transparent px-2 py-1.25 text-left font-sans text-md text-text-dim transition-colors hover:bg-bg-soft hover:text-text aria-[current=true]:border-border aria-[current=true]:bg-bg-panel aria-[current=true]:font-semibold aria-[current=true]:text-text aria-[current=true]:shadow-sm";
const ROW = `${ROW_BASE} items-center`;
const ROW_STACK = `${ROW_BASE} items-start`;
/** A glyph or dot box one title line high, so it sits on that line. */
const ON_TITLE_LINE = "grid h-lh shrink-0 place-items-center";
const ROW_TEXT = "flex min-w-0 flex-1 flex-col gap-px";
const ROW_META = "min-w-0 flex-1 truncate text-sm font-normal text-text-muted";
const SECTION = "flex flex-col gap-0.5";
const QUIET = "px-2 py-1 text-sm text-text-muted";
function SectionHead({ label, onAll, allTestId }: { label: string; onAll?: () => void; allTestId?: string }) {
  return (
    <div className="flex items-center justify-between px-2 pb-1">
      <span className={SECTION_LABEL}>{label}</span>
      {onAll && allTestId && <SectionAction label="All" onClick={onAll} testId={allTestId} ariaLabel={`All ${label.toLowerCase()}`} />}
    </div>
  );
}

/** A plan's sessions as small marks (board 11 `.tz-mini`): done forest, the
 *  next one a lighter green still 3:1 on the sidebar (sap-500; sap-300 was
 *  1.85:1), the rest the soft track (the row's "session 2 of 4" says it in words). */
function PlanMarks({ plan }: { plan: Plan }) {
  return (
    <span aria-hidden="true" className="flex shrink-0 gap-0.5">
      {plan.sessions.map((s) => {
        const mark = planMarkOf(s);
        return <i key={s.index} data-mark={mark} className={cn("block h-1 w-2 rounded-full bg-bg-soft", mark === "done" && "bg-brand-forest", mark === "current" && "bg-sap-500")} />;
      })}
    </span>
  );
}

/**
 * A plan or chat row's words: the title with its course's dot at the line's
 * right end, then the meta line ("session 2 of 4", "today") and `trail` (a
 * plan's marks) under the dot. The course's code is no longer shown (owner,
 * 2026-12-05): a screen reader hears it before the meta line, and the dot's
 * tooltip names the course.
 */
function RowWords({ title, titleClass, meta, course, trail }: {
  title: string; titleClass?: string; meta: string; course: RowCourse; trail?: React.ReactNode;
}) {
  return (
    <span className={ROW_TEXT}>
      <span className="flex min-w-0 items-start gap-2">
        <span className={cn("min-w-0 flex-1 truncate", titleClass)}>{title}</span>
        <span data-course-dot="" className={cn(ON_TITLE_LINE, "w-2 group-hover/row:invisible group-focus-within/row:invisible group-data-[menu=open]/row:invisible")} title={course.name || undefined} aria-hidden>
          <span className="size-2 rounded-full bg-(--dot)" style={dotColor(course.color)} />
        </span>
      </span>
      <span className="flex min-w-0 items-center gap-2">
        <span className={ROW_META}>{course.code && <span className="sr-only">{course.code} · </span>}{meta}</span>
        {trail}
      </span>
    </span>
  );
}

export type TutorSidebarProps<C extends SidebarChat> = {
  courses: EnrolledCourse[] | null;
  /** The course whose page is on screen (its row is current); null elsewhere. */
  courseId: string | null;
  /** The student's plans, every course's (the in-progress ones are listed); null until read. */
  plans: readonly Plan[] | null;
  /** The recent chats, every course's, newest first. */
  chats: readonly C[];
  /** The chat on screen (its row is current). */
  currentChatId: string | null;
  query: string;
  setQuery: (q: string) => void;
  newDisabled: boolean;
  /** False on a phone, where the TopBar carries New. */
  showNew: boolean;
  onNewPlan: () => void;
  onNewChat: () => void;
  onCourse: (courseId: string) => void;
  /** A plan row: go into the plan (its next session, started or resumed). */
  onPlan: (planId: string) => void;
  /** "All" over the plans: the Plans page (board 10). */
  onPlans: () => void;
  onChat: (chatId: string) => void;
  /** "All" over the chats. */
  onAllChats: () => void;
  /** Rename and delete a chat (#866 K31); absent, its rows have neither. */
  onRename?: (chat: C, title: string) => void;
  onDelete?: (chat: C) => void;
  onHide: () => void;
  /** Present when the chats failed to load: they say so, never "No chats yet". */
  onRetryChats?: (() => void) | null;
};

type WithCourse = { courseOf: (courseId: string | null) => RowCourse };

/**
 * The Tutor's own sidebar (board 11; docs/design/tutor-plans-hierarchy.md
 * rule 4): "Tutor" and its hide button, New plan and New chat, a search over
 * the plans and chats, then Courses, Plans (in progress, every course's) and
 * Chats (recent, every course's). Nothing else: nothing here is "due".
 */
export function TutorSidebar<C extends SidebarChat>(props: TutorSidebarProps<C>) {
  const { courses, query, setQuery, newDisabled, showNew, onNewPlan, onNewChat, onHide } = props;
  const courseOf = (id: string | null) => rowCourseOf(courses, id);
  return (
    <nav aria-label="Tutor" data-testid="tutor-sidebar"
      className="flex w-63 min-w-0 shrink-0 flex-col overflow-hidden border-r border-r-border bg-bg-subtle">
      {/* The head (title, New, search) stays put; only the lists scroll (PR #866 review). */}
      <div className="flex shrink-0 flex-col gap-4.5 px-3 pt-4 pb-4.5">
        <div className="flex items-center justify-between px-1.5">
          <h2 className="h-serif m-0 text-2xl font-medium tracking-[-0.01em]">Tutor</h2>
          <button type="button" onClick={onHide} aria-label="Hide tutor sidebar" data-testid="tutor-sidebar-hide"
            className={cn(GLYPH_BUTTON, "size-7.5")}>
            <SidebarGlyph />
          </button>
        </div>
        {/* New and search sit close together, apart from the title (owner, 2026-12-07). */}
        <div className="flex flex-col gap-2">
          {showNew && (
            <div className="flex gap-1.5">
              <Button data-testid="tutor-side-new-plan" variant="primary" size="sm" className="flex-1 justify-center" onClick={onNewPlan} disabled={newDisabled}>
                <Icon name="plus" size={13} /> New plan
              </Button>
              <Button data-testid="tutor-side-new-chat" size="sm" className="flex-1 justify-center" onClick={onNewChat} disabled={newDisabled}>
                <ChatGlyph size={14} /> New chat
              </Button>
            </div>
          )}
          <SearchField size="sm" value={query} onChange={setQuery} label="Search plans and chats" placeholder="Search plans and chats"
            testid="tutor-session-search" className="flex-none" />
        </div>
      </div>
      {/* Only the lists scroll; their last rows fade out at the bottom edge, so a
          long list reads as one that goes on rather than one cut off mid-row. */}
      <div className="flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto px-3 pb-6 [mask-image:linear-gradient(to_bottom,black_calc(100%-var(--spacing)*8),transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden [&>*]:shrink-0">
        <CourseList courses={courses} courseId={props.courseId} onCourse={props.onCourse} />
        <PlanList plans={props.plans} query={query} onPlan={props.onPlan} onPlans={props.onPlans} courseOf={courseOf} />
        <ChatList {...props} courseOf={courseOf} />
      </div>
    </nav>
  );
}

function CourseList({ courses, courseId, onCourse }: Pick<TutorSidebarProps<SidebarChat>, "courses" | "courseId" | "onCourse">) {
  if (!courses || courses.length === 0) return null;
  return (
    <section aria-label="Courses" className={SECTION}>
      <SectionHead label="Courses" />
      {courses.map((c) => (
        <button key={c.course_id} type="button" data-testid={`tutor-course-${c.course_id}`} className={ROW}
          aria-current={courseId === c.course_id ? "true" : undefined} onClick={() => onCourse(c.course_id)}>
          <span className="size-2.25 shrink-0 rounded-full bg-(--dot)" style={dotColor(courseColor(c))} aria-hidden />
          <span className="min-w-0 flex-1 truncate">
            {c.course_code && <><b className="font-semibold text-text">{c.course_code}</b>{" "}</>}
            <span className={c.course_code ? "text-sm font-normal text-text-muted" : undefined}>{c.nickname || c.course_name}</span>
          </span>
        </button>
      ))}
    </section>
  );
}

function PlanList({ plans, query, onPlan, onPlans, courseOf }: Pick<TutorSidebarProps<SidebarChat>, "plans" | "query" | "onPlan" | "onPlans"> & WithCourse) {
  const shown = plans ? sidebarPlans(plans, query) : null;
  return (
    <section aria-label="Plans" data-testid="tutor-side-plans" className={SECTION}>
      <SectionHead label="Plans" onAll={onPlans} allTestId="tutor-side-plans-all" />
      {shown?.map((p) => (
        <button key={p.id} type="button" data-testid={`tutor-side-plan-${p.id}`} className={ROW_STACK} onClick={() => onPlan(p.id)}>
          <span className={cn(ON_TITLE_LINE, "w-4 text-brand-forest")} data-glyph="plan"><PlanGlyph size={14} /></span>
          <RowWords title={p.target.title} titleClass="text-text" meta={planProgressWords(p)} course={courseOf(p.course_id)}
            trail={<PlanMarks plan={p} />} />
        </button>
      ))}
      {shown?.length === 0 && <div className={QUIET}>{query.trim() ? "No plans match." : "No plans yet."}</div>}
    </section>
  );
}

function ChatList<C extends SidebarChat>({ chats, query, currentChatId, onChat, onAllChats, onRename, onDelete, onRetryChats, courseOf }: TutorSidebarProps<C> & WithCourse) {
  const shown = sidebarChats(chats, query);
  return (
    <section aria-label="Chats" data-testid="tutor-side-chats" className={SECTION}>
      <SectionHead label="Chats" onAll={onAllChats} allTestId="tutor-side-chats-all" />
      {shown.length > 0 && (
        <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
          {shown.map((c) => {
            const current = c.id === currentChatId;
            const open = (
              <button type="button" data-testid={`tutor-side-chat-${c.id}`} aria-current={current ? "true" : undefined}
                className={ROW_STACK}
                onClick={() => { if (!current) onChat(c.id); }}>
                {/* an older plan-less loop session (it wraps up, it is no chat) wears the session spark */}
                <span className={cn(ON_TITLE_LINE, "w-4 text-text-muted")} data-glyph={c.kind === "session" ? "session" : "chat"}>
                  {c.kind === "session" ? <NewSessionGlyph size={13} /> : <ChatGlyph size={14} />}
                </span>
                <RowWords title={c.title} meta={chatSideWhen(c.when)} course={courseOf(c.courseId)} />
              </button>
            );
            return (
              <li key={c.id}>
                {onRename && onDelete
                  ? <SidebarSessionRow row={c} title={c.title} onRename={onRename} onDelete={onDelete}>{open}</SidebarSessionRow>
                  : open}
              </li>
            );
          })}
        </ul>
      )}
      {shown.length === 0 && !onRetryChats && <div className={QUIET}>{query.trim() ? "No chats match." : "No chats yet."}</div>}
      {onRetryChats && (
        <div role="status" data-testid="tutor-recents-error" className={QUIET}>
          Couldn&apos;t load your chats.{" "}
          <button type="button" data-testid="tutor-recents-retry" className="cursor-pointer border-0 bg-transparent p-0 text-sm text-accent underline" onClick={onRetryChats}>Try again</button>
        </div>
      )}
    </section>
  );
}
