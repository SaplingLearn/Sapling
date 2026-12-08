"use client";
// The course page's Plan section (board 1): "Plan", then the course's active
// plan as its card, or (none yet) a card that offers New plan; under it the
// line naming the plans already finished (each opens Plans, where they are). Loading,
// failed, empty and the plan cross-fade in one place, so the section never
// jumps between them.
import React from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Skeleton } from "@/components/Skeleton";
import { EmptyState } from "@/components/ui/EmptyState";
import { Icon } from "@/components/Icon";
import { useMotionPresets } from "@/lib/motion";
import { activePlan, type PlanRead, type SkillById } from "@/lib/plans/usePlans";
import type { Plan } from "@/lib/plans/types";
import { LoadFailed } from "../../tutor/TutorPages";
import { COURSE_PAGE_COPY, endedPlans } from "./coursePlanCopy";
import { PlanCard } from "./PlanCard";
import { CourseSection } from "./Section";

import { Button } from "@/components/ui";

/** "✓ 2 finished in CS 112: Quiz 2 · Nov 20 · Problem set 4 · Nov 14". */
function FinishedLine({ plans, courseId, code, onAllPlans }: { plans: Plan[] | null; courseId: string; code: string; onAllPlans: () => void }) {
  const ended = endedPlans(plans, courseId);
  if (ended.length === 0) return null;
  return (
    <p className="m-0 mt-2.5 flex flex-wrap items-center gap-2 px-0.5 text-sm text-text-muted" data-testid="plan-finished">
      <Icon name="check" size={12} />
      <span>{COURSE_PAGE_COPY.finished(ended.length, code)}</span>
      {ended.map((p, i) => (
        <React.Fragment key={p.id}>
          {i > 0 && <span aria-hidden="true">·</span>}
          <Button variant="link" className="text-sm font-semibold text-text-dim" onClick={onAllPlans} data-testid={`plan-finished-${p.id}`}>
            {p.label}
          </Button>
        </React.Fragment>
      ))}
    </p>
  );
}

type Shown = "loading" | "failed" | "empty" | "plan";

function shownOf(read: PlanRead<Plan[]>, plan: Plan | null): Shown {
  if (plan) return "plan";
  if (read.failed) return "failed";
  return read.loading ? "loading" : "empty";
}

export function CoursePlan({ read, courseId, code, skillById, nameOf, onAllPlans, onNewPlan, onStartSession }: {
  /** The course's plans (`usePlans`). */
  read: PlanRead<Plan[]>;
  courseId: string;
  code: string;
  skillById: SkillById;
  nameOf: (conceptId: string) => string;
  /** Plans (board 10), where the finished plans are listed. */
  onAllPlans: () => void;
  onNewPlan: () => void;
  onStartSession: (planId: string, index: number) => Promise<void>;
}) {
  const m = useMotionPresets();
  const plan = activePlan(read.data, courseId);
  const shown = shownOf(read, plan);
  const body: Record<Shown, () => React.ReactNode> = {
    loading: () => <div aria-busy="true" data-testid="plan-loading" className="card p-6"><Skeleton height={220} radius="var(--r-md)" /></div>,
    failed: () => <LoadFailed testId="plan-error" what="your plans" onRetry={read.refresh} />,
    empty: () => (
      <div className="card px-6" data-testid="plan-empty">
        <EmptyState title={COURSE_PAGE_COPY.noPlanTitle} body={COURSE_PAGE_COPY.noPlanBody}
          action={<Button variant="primary" onClick={onNewPlan} data-testid="plan-empty-new">{COURSE_PAGE_COPY.newPlan}</Button>} />
      </div>
    ),
    plan: () => plan && <PlanCard plan={plan} skillById={skillById} nameOf={nameOf} onStartSession={onStartSession} />,
  };
  return (
    <CourseSection label={COURSE_PAGE_COPY.plan} labelId="chat-course-plan" testId="plan-section">
      {/* One cell: what leaves fades out over what arrives, so the section keeps its place. */}
      <div className="grid">
        <AnimatePresence initial={false}>
          <motion.div key={shown} {...m.fade} className="col-start-1 row-start-1 min-w-0">{body[shown]()}</motion.div>
        </AnimatePresence>
      </div>
      <FinishedLine plans={read.data} courseId={courseId} code={code} onAllPlans={onAllPlans} />
    </CourseSection>
  );
}
