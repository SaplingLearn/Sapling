"use client";
// Review in Study, rebuilt (Tutor redesign phase 4;
// design: learn/__fixtures__/review.design.html, the Claude Design board).
// The queue's head: the title "Review", which course the queue serves (one
// chip per course and "All courses", the only chips on the page because they
// are the only thing to pick), and where the student is ("3 of 9"). The old
// head's "N min left" chip is gone: it changed no decision on the page.
import React, { useId } from "react";
import type { EnrolledCourse } from "@/lib/api";

// The head after the Claude Design board: the title, the course chips and the
// progress on one wrapping line. Each chip IS its radio — the input is hidden
// but still focusable and read, and the chip wears its focus ring.
const CHIP = [
  "relative inline-flex min-h-[30px] cursor-pointer items-center rounded-full border border-border bg-bg-panel px-3 text-sm text-text",
  "data-[picked=true]:border-accent data-[picked=true]:bg-accent-soft data-[picked=true]:font-semibold",
  "[&_input]:absolute [&_input]:size-px [&_input]:opacity-0",
  "has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-2 has-[input:focus-visible]:outline-accent",
].join(" ");

export const REVIEW_COPY = {
  title: "Review",
  allCourses: "All courses",
  scope: "Course",
} as const;

/** The review queue's course scope: "" serves every course. */
export type ReviewScope = { courses: readonly EnrolledCourse[]; value: string; onChange: (courseId: string) => void };

/** "3 of 9": the item on screen among those answered this visit plus what
 *  today's remaining budget still covers (the served item included); null
 *  with nothing on screen. */
export function reviewProgress(done: number, inBudget: number | null | undefined, onScreen: boolean): string | null {
  if (!onScreen || inBudget == null || inBudget < 1) return null;
  return `${done + 1} of ${done + inBudget}`;
}

export function ReviewHead({ scope, progress }: { scope: ReviewScope; progress: string | null }) {
  const name = useId();
  const label = (c: EnrolledCourse) => c.course_code || c.nickname || c.course_name;
  return (
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="h-serif m-0 text-2xl">{REVIEW_COPY.title}</h2>
      {scope.courses.length > 1 && (
        <div role="radiogroup" aria-label={REVIEW_COPY.scope} className="flex flex-wrap gap-1.5" data-testid="review-scope">
          {[...scope.courses.map((c) => ({ id: c.course_id, text: label(c) })), { id: "", text: REVIEW_COPY.allCourses }].map((o) => (
            <label key={o.id || "all"} className={CHIP} data-picked={o.id === scope.value ? "true" : "false"}
              data-testid={`review-scope-${o.id || "all"}`}>
              <input type="radio" name={name} value={o.id} checked={o.id === scope.value} onChange={() => scope.onChange(o.id)} />
              {o.text}
            </label>
          ))}
        </div>
      )}
      {progress && <span className="ml-auto text-md tabular-nums text-text-dim" data-testid="review-progress">{progress}</span>}
    </div>
  );
}
