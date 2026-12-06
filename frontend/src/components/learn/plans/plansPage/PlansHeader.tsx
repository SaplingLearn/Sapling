"use client";
// Plans (board 10): the page's head: the title and its line, the course
// filter and New plan. The Tutor sidebar beside the page is the way back.
import { useId, useLayoutEffect, useRef } from "react";
import { Icon } from "@/components/Icon";
import { Toggle } from "@/components/ui";
import type { PlanCourse } from "../pageProps";
import { ALL_COURSES } from "./model";

export function PlansHeader({ courses, filter, onFilter, onNewPlan }: {
  courses: readonly PlanCourse[];
  filter: string;
  onFilter: (filter: string) => void;
  /** New plan, for the filtered course (else the Tutor's). */
  onNewPlan: () => void;
}) {
  const labelId = useId();
  // The Tutor moves focus to a page's title when the page changes.
  const heading = useRef<HTMLHeadingElement>(null);
  useLayoutEffect(() => {
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    heading.current?.focus({ preventScroll: true });
  }, []);
  const options = [{ value: ALL_COURSES, label: "All courses" }, ...courses.map((c) => ({ value: c.course_id, label: c.code }))];
  return (
    <header className="flex flex-wrap items-end gap-4">
      <div className="min-w-0">
        <h1 ref={heading} tabIndex={-1} className="h-serif m-0 text-4xl leading-[1.15] text-text focus:outline-none">Plans</h1>
        <p className="mt-1.5 mb-0 text-base text-text-dim">Every plan in every course. Open one to see its sessions and concepts.</p>
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        <span id={labelId} className="sr-only">Course</span>
        <Toggle options={options} value={filter} onChange={onFilter} testid="plans-filter" labelledBy={labelId} />
        <button type="button" data-testid="plans-new" className="btn" onClick={onNewPlan}>
          <Icon name="plus" size={14} />New plan
        </button>
      </div>
    </header>
  );
}
