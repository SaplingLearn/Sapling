"use client";
// The course page's head: the course's name large, its code small and quiet
// off to the right with the course's dot, and the catalog blurb under them.
// There is no TopBar over it.
// "Show sessions" (while the sidebar is hidden) is not in the head: it is
// pinned in the page's top-left corner (owner, 2026-12-03), out of the flow,
// so the course's name sits in the same place with the sidebar shown or hidden.
import React, { useLayoutEffect, useRef } from "react";
import type { EnrolledCourse } from "@/lib/api";
import { dotColor } from "../../tutor/sessions";
import { SidebarGlyph } from "../../tutor/TutorIcons";
import { cn } from "@/lib/cn";
import { COURSE_GUTTER } from "../../tutor/gutter";

export const COURSE_HEAD_COPY = { showSessions: "Show sessions" };

/** The catalog description's first sentence: the head's one italic line. */
export function courseBlurb(description: string | null | undefined): string | null {
  const text = (description ?? "").replace(/\s+/g, " ").trim();
  if (!text) return null;
  const end = text.search(/[.!?](\s|$)/);
  return end >= 0 ? text.slice(0, end + 1) : text;
}

/**
 * "Show sessions", in the top-left corner of the course page while the sidebar
 * is hidden. A strip with no height that sticks to the top of the page's
 * scroller, so the button takes no room in the page and stays in the corner
 * while the page scrolls; it goes first in the page's root (before the head,
 * so before the title for the keyboard). The head's 80px of top padding keeps
 * the name and the code clear of it; its background keeps it readable over
 * what scrolls under it.
 */
export function CourseShowSessions({ onClick }: {
  /** Shows the hidden sidebar; null while it is shown, and then nothing is drawn. */
  onClick: (() => void) | null;
}) {
  if (!onClick) return null;
  return (
    // A phone's own top bar already holds "Show sessions" (LoopLearn renderTop).
    <div className="sticky top-0 z-20 h-0 w-full shrink-0 max-md:hidden">
      {/* The icon alone (owner, 2026-12-03), as the sidebar's own Hide button is; its name is the label. */}
      <button type="button" onClick={onClick} data-testid="chat-course-show-side"
        aria-label={COURSE_HEAD_COPY.showSessions} title={COURSE_HEAD_COPY.showSessions}
        className="absolute top-3 left-3 inline-grid size-7.5 cursor-pointer place-items-center rounded-sm border border-transparent bg-bg text-text-dim transition-colors hover:bg-bg-soft hover:text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <SidebarGlyph />
      </button>
    </div>
  );
}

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
  const code = course.course_code || course.course_name;
  const blurb = courseBlurb(course.description);
  const named = !!(course.course_code && course.course_name);
  return (
    <header className={cn("flex w-full flex-col pt-20 pb-2", COURSE_GUTTER)} data-testid="chat-course-head">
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
