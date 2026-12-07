"use client";
// New plan (board 9): a goal, the concepts it needs, and a few sessions to get
// there. As wide as the course page (its gutter and columns): the form's
// numbered steps on the left and "Your plan" beside them; the Tutor sidebar
// beside the page is the way back. The form's pieces live in ./newPlan/. Until
// the options load the form and the card are skeletons; a failed read says so
// with a retry.
import React, { useCallback, useRef, useState } from "react";
import { Skeleton } from "@/components/Skeleton";
import { cn } from "@/lib/cn";
import { usePlanOptions } from "@/lib/plans/usePlans";
import { LoadFailed } from "../tutor/TutorPages";
import { COURSE_GUTTER } from "../tutor/gutter";
import { PAGE_GRID } from "./newPlan/bits";
import { NewPlanForm } from "./newPlan/NewPlanForm";
import { useCourseCategories } from "./newPlan/useCourseCategories";
import type { PlanPageProps } from "./pageProps";

export type NewPlanProps = PlanPageProps & {
  /** "Today" (tests). */
  today?: Date;
};

function PageHead({ heading }: { heading: React.Ref<HTMLHeadingElement> }) {
  return (
    <header>
      <h1 ref={heading} id="new-plan-title" tabIndex={-1} className="h-serif m-0 text-4xl leading-[1.15] text-text focus:outline-none">New plan</h1>
    </header>
  );
}

function Loading({ head }: { head: React.ReactNode }) {
  return (
    <div role="status" aria-label="Loading New plan" data-testid="new-plan-loading" className={PAGE_GRID}>
      <div className="flex min-w-0 flex-col gap-7.5">
        {head}
        {[124, 180, 120].map((h, i) => (
          <div key={i} className="flex flex-col gap-2">
            <Skeleton width={120} height={13} />
            <Skeleton height={h} radius="var(--r-md)" />
          </div>
        ))}
      </div>
      <div className="card flex flex-col gap-3 p-5.5">
        <Skeleton width={80} height={12} />
        <Skeleton width="60%" height={26} />
        <Skeleton width="45%" height={13} />
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} height={40} radius="var(--r-md)" />)}
        <Skeleton height={40} radius="var(--r-sm)" />
      </div>
    </div>
  );
}

export function NewPlan(props: NewPlanProps) {
  const { userId, courseId, courses } = props;
  const options = usePlanOptions(userId, courseId);
  const categories = useCourseCategories(userId, courseId);
  const [today] = useState(() => props.today ?? new Date());
  const code = courses.find((c) => c.course_id === courseId)?.code ?? "";
  // Like every Tutor page, the title takes focus when the page opens; when the
  // skeleton gives way to the form it takes it back only if it had it (focus
  // left with the skeleton's title, so nothing else holds it).
  const opened = useRef(false);
  const heading = useCallback((el: HTMLHeadingElement | null) => {
    if (!el) return;
    const lost = !document.activeElement || document.activeElement === document.body;
    if (opened.current && !lost) return;
    opened.current = true;
    if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
    el.focus({ preventScroll: true });
  }, []);
  const head = <PageHead heading={heading} />;
  const body = () => {
    if (options.data && courseId) {
      return <NewPlanForm {...props} courseId={courseId} code={code} options={options.data} edges={props.edges}
        categories={categories} today={today} head={head} />;
    }
    if (options.failed || !courseId) {
      return (
        <div className="flex max-w-170 flex-col gap-7.5">
          {head}
          <LoadFailed what="this course's plan choices" onRetry={options.refresh} testId="new-plan-load-failed" />
        </div>
      );
    }
    return <Loading head={head} />;
  };
  return (
    <div data-testid="new-plan" className="flex min-h-0 flex-1 flex-col">
      <div className="@container min-h-0 flex-1 overflow-y-auto">
        <div className={cn("w-full pt-16 pb-14", COURSE_GUTTER)}>{body()}</div>
      </div>
    </div>
  );
}
