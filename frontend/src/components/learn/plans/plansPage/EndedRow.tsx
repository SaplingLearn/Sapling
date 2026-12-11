"use client";
// Plans (board 10): a finished or stopped plan's row in the Finished list.
// Its title and course; how it went ("4 sessions · Nov 12 to Nov 20", or
// "Stopped after 1 of 3 sessions · Nov 6"); the readiness it ended with. The
// row is the plan's whole summary: it opens nothing (the course page shows
// only the course's active plan, so it has no place for an ended one).
import type { Ref } from "react";
import { motion } from "framer-motion";
import type { ConceptLevel } from "@/lib/plans/usePlans";
import type { Plan } from "@/lib/plans/types";
import { CourseTag } from "../parts/CourseTag";
import { ReadinessKey } from "../parts/ReadinessKey";
import type { PlanCourse } from "../pageProps";
import { endedLine } from "./model";
import { itemMotion, type PlansMove } from "./move";

export function EndedRow({ ref, plan, course, levels, ready, move }: {
  plan: Plan;
  course: PlanCourse | undefined;
  /** The plan's concepts at the end (its `readiness_end`). */
  levels: ConceptLevel[];
  ready: number;
  move: PlansMove;
  /** AnimatePresence's popLayout measures the row through it. */
  ref?: Ref<HTMLLIElement>;
}) {
  const stopped = plan.status === "stopped";
  return (
    <motion.li ref={ref} {...itemMotion(move)} data-testid={`plans-ended-${plan.id}`}
      className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.1fr)] items-center gap-4 border-t border-border px-4.5 py-3.25 font-sans text-text first:border-t-0">
      <span className="flex min-w-0 flex-col gap-0.75">
        <b className="truncate text-base font-semibold text-text">{plan.target.title}</b>
        {course && <CourseTag code={course.code} color={course.color} testId={`plans-ended-course-${plan.id}`} />}
      </span>
      <span className="text-md text-text-dim">{endedLine(plan)}</span>
      {/* The squares wrap inside the column (a plan holds up to 40), and the
          end line goes under them once they fill it. */}
      <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <ReadinessKey concepts={levels} legend={false} className="min-w-0" testId={`plans-ended-readiness-${plan.id}`} />
        {stopped
          ? <small className="text-sm text-text-muted">Stopped early</small>
          : <small className="text-sm whitespace-nowrap text-text-dim">{ready} of {levels.length} ready at the end</small>}
      </span>
    </motion.li>
  );
}
