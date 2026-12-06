"use client";
// The course page's head (board 1): the course's name large and, at the right
// end of the row (the left column's: the right column runs from the top of
// the page beside it), its label: the course's dot and code. Not a menu
// (owner, 2026-12-06: the sidebar already switches courses). The library is
// the Course files section's "All".
// "Show sidebar" (while the sidebar is hidden) is not in the head: it is
// LoopLearn's one control in the main column's corner (tutor/SidebarReopen),
// out of the flow, so the course's name sits in the same place either way.
import React, { useLayoutEffect, useRef } from "react";
import type { EnrolledCourse } from "@/lib/api";
import { dotColor } from "../../tutor/sessions";

const LABEL = "inline-flex h-8 shrink-0 items-center gap-2 rounded-full border border-border bg-bg-panel px-3 font-sans text-md font-semibold text-text";
const DOT = "size-2.25 shrink-0 rounded-full bg-(--dot)";

export function CourseHead({ course, color }: {
  course: EnrolledCourse;
  /** The course's dot colour, as the sidebar paints it. */
  color: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    heading.current?.focus({ preventScroll: true });
  }, []);
  return (
    <header className="flex w-full items-baseline gap-4" data-testid="chat-course-head">
      {/* A course with no separate name keeps its code as the title; the label
          sits on the title's first line (baseline), however many lines it wraps to. */}
      <h1 ref={heading} tabIndex={-1} data-testid="chat-course-name"
        className="h-serif m-0 min-w-0 flex-1 text-6xl leading-[1.15] tracking-[-0.02em] text-text [overflow-wrap:anywhere] focus:outline-none max-md:text-4xl">
        {course.course_name || course.course_code}
      </h1>
      <span data-testid="chat-course-code" className={LABEL}>
        <span aria-hidden="true" className={DOT} style={dotColor(color)} />
        {course.course_code || course.course_name}
      </span>
    </header>
  );
}
