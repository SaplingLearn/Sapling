"use client";
// The course page's head: the course's name large, its code small and quiet
// off to the right with the course's dot, the catalog blurb under them, and,
// while the sidebar is hidden, "Show sessions" above.
// There is no TopBar over it.
import React, { useLayoutEffect, useRef } from "react";
import type { EnrolledCourse } from "@/lib/api";
import { dotColor } from "../../tutor/sessions";
import { SidebarGlyph } from "../../tutor/TutorIcons";
import { cn } from "@/lib/cn";
import { TUTOR_GUTTER } from "../../tutor/gutter";

export const COURSE_HEAD_COPY = { showSessions: "Show sessions" };

/** The catalog description's first sentence: the head's one italic line. */
export function courseBlurb(description: string | null | undefined): string | null {
  const text = (description ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const end = text.search(/[.!?](\s|$)/);
  return end >= 0 ? text.slice(0, end + 1) : text;
}

export function CourseHead({ course, color, onShowSide }: {
  course: EnrolledCourse;
  /** The course's dot colour, as the sidebar paints it. */
  color: string;
  onShowSide: (() => void) | null;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    heading.current?.focus({ preventScroll: true });
  }, []);
  const code = course.course_code || course.course_name;
  const blurb = courseBlurb(course.description);
  const named = !!(course.course_code && course.course_name);
  return (
    <header className={cn("mx-auto flex w-full max-w-7xl flex-col pt-10 pb-2", TUTOR_GUTTER)} data-testid="chat-course-head">
      {onShowSide && (
        <button type="button" onClick={onShowSide} data-testid="chat-course-show-side"
          className="inline-flex items-center gap-1 self-start border-0 bg-transparent pb-1 font-sans text-md text-text-muted hover:text-text">
          <SidebarGlyph size={15} /> {COURSE_HEAD_COPY.showSessions}
        </button>
      )}
      {/* The name is the title; the code sits quietly off to the right of it
          (owner, 2026-12-01), with the course's colour dot. A course with no
          separate name keeps its code as the title, and nothing on the right. */}
      <div className="flex min-w-0 items-baseline justify-between gap-6">
        <h1 ref={heading} tabIndex={-1} data-testid="chat-course-name"
          className="h-serif m-0 min-w-0 text-5xl leading-[1.1] tracking-[-0.02em] [overflow-wrap:anywhere] focus:outline-none max-md:text-3xl">
          {named ? course.course_name : code}
        </h1>
        {named && (
          <span data-testid="chat-course-code" style={dotColor(color)}
            className="inline-flex flex-none items-center gap-2 font-sans text-md font-medium whitespace-nowrap text-text-muted">
            <span aria-hidden="true" className="size-2 rounded-full bg-(--dot)" />
            {course.course_code}
          </span>
        )}
      </div>
      {blurb && (
        <p className="body-serif m-0 mt-1.5 max-w-[640px] truncate text-base leading-[1.55] italic text-text-dim" data-testid="chat-course-blurb"
          title={blurb}>{blurb}</p>
      )}
    </header>
  );
}
