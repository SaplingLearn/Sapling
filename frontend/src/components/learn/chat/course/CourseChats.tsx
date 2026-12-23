"use client";
// The course page's chats (board 1): free conversations (a quick check in one
// counts like any other). The ask box, the main column's full width under the
// plan, starts one from what is typed; the Chats section (a third of the row
// beside the artifacts) lists every session of the course that is not a
// plan's (its chats, and older plan-less sessions), newest first, each its
// title and day, and its one-line summary.
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import { LoadFailed } from "../../tutor/TutorPages";
import { sessionTitle, type TutorSessionRow } from "../../tutor/sessions";
import { MessageBox } from "../MessageBox";
import type { AttachedFile, AttachSource } from "@/components/chat/AttachPicker";
import { COURSE_PAGE_COPY, chatWhen } from "./coursePlanCopy";
import { CourseNote, CourseSection } from "./Section";

/** How many chats the page lists; the rest are in the sidebar. */
const CHATS = 6;

function ChatRow({ row, course, onOpen }: { row: TutorSessionRow; course: EnrolledCourse; onOpen: () => void }) {
  const title = sessionTitle(row, course);
  return (
    <li className="border-t border-border first:border-t-0">
      <button type="button" onClick={onOpen} data-testid={`chat-course-session-${row.id}`}
        className="-mx-2 grid w-[calc(100%+var(--spacing)*4)] cursor-pointer grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-0.75 rounded-md border-0 bg-transparent px-2 py-2.75 text-left font-sans transition-colors duration-[var(--dur-fast)] ease-[var(--ease)] hover:bg-bg-subtle">
        <b className="truncate text-base font-semibold text-text" title={title}>{title}</b>
        <time dateTime={row.startedAt} className="text-sm whitespace-nowrap text-text-muted">{chatWhen(row.startedAt)}</time>
        {row.summaryLine && <span className="col-span-2 truncate text-sm text-text-dim" title={row.summaryLine}>{row.summaryLine}</span>}
      </button>
    </li>
  );
}

/** The ask box, a row of its own under the plan: starts a chat from what is typed. */
export function CourseAsk({ code, busy, onType, attach, screenshotUser }: {
  code: string;
  busy: boolean;
  /** What the student typed: starts a chat named for it (with the files picked for it). */
  onType: (text: string, files?: readonly AttachedFile[], imageIds?: readonly string[]) => void;
  /** Whose screenshots the box can carry (components/chat/Screenshots.tsx). */
  screenshotUser?: string | null;
  /** The box's "+": the course's Library files. */
  attach?: AttachSource | null;
}) {
  return (
    <CourseSection label={COURSE_PAGE_COPY.startChat} labelId="chat-course-ask">
      <MessageBox placeholder={COURSE_PAGE_COPY.ask(code)} busy={busy} onSend={onType} attach={attach}
        screenshotUser={screenshotUser} testId="chat-home-box" />
    </CourseSection>
  );
}

export function CourseChats({ course, code, sessions, onOpen, onRetry }: {
  course: EnrolledCourse;
  code: string;
  sessions: TutorSessionRow[];
  onOpen: (row: TutorSessionRow) => void;
  /** The sessions did not load: Try again. */
  onRetry?: (() => void) | null;
}) {
  const chats = sessions.filter((s) => s.kind !== "plan");
  const list = () => {
    if (onRetry) return <LoadFailed testId="chat-course-sessions-error" what="your past sessions" onRetry={onRetry} />;
    if (chats.length === 0) return <CourseNote>{COURSE_PAGE_COPY.noChats(code)}</CourseNote>;
    return (
      <ul className="m-0 flex list-none flex-col p-0" data-testid="chat-course-chats">
        {chats.slice(0, CHATS).map((s) => <ChatRow key={s.id} row={s} course={course} onOpen={() => onOpen(s)} />)}
      </ul>
    );
  };
  return (
    <CourseSection label={COURSE_PAGE_COPY.chats} labelId="chat-course-sessions">
      {list()}
    </CourseSection>
  );
}
