"use client";
// Plans (board 10, docs/design/tutor-plans/10-plans.png): every plan in every
// course. The head with the course filter and New plan; "In progress", a card
// per active plan; "Finished", a row per ended one. A failed read says it
// couldn't load, with a retry; the page never spins or crashes.
import { useState } from "react";
import { EmptyState } from "@/components/ui";
import { cn } from "@/lib/cn";
import { usePlans, type PlanRead } from "@/lib/plans/usePlans";
import type { Plan } from "@/lib/plans/types";
import { COURSE_GUTTER } from "../tutor/gutter";
import { LoadFailed } from "../tutor/TutorPages";
import type { PlanPageProps } from "./pageProps";
import { usePlanLookup } from "./plansPage/lookup";
import { ALL_COURSES } from "./plansPage/model";
import { PlansHeader } from "./plansPage/PlansHeader";
import { PlansLists, type PlansListsProps } from "./plansPage/PlansLists";
import { PlansSkeleton } from "./plansPage/PlansSkeleton";

export type PlansPageProps = PlanPageProps;

export function PlansPage({ userId, courses, courseId, nodes, onOpenPlan, onNewPlan, onStartSession }: PlansPageProps) {
  const read = usePlans(userId, null);
  const [filter, setFilter] = useState<string>(ALL_COURSES);
  const [today] = useState(() => new Date());
  const lookup = usePlanLookup(courses, nodes);
  const newPlan = () => onNewPlan(filter === ALL_COURSES ? courseId : filter);
  const filterCode = filter === ALL_COURSES ? null : lookup.courseOf(filter)?.code ?? null;
  return (
    <div data-testid="plans-page" className="flex min-h-0 flex-1 flex-col">
      <div className="@container min-h-0 flex-1 overflow-y-auto">
        <div className={cn("flex flex-col gap-7.5 pt-16 pb-14", COURSE_GUTTER)}>
          <PlansHeader courses={courses} filter={filter} onFilter={setFilter} onNewPlan={newPlan} />
          <PlansBody read={read} onNewPlan={newPlan}
            lists={{ filter, filterCode, lookup, today, onStart: onStartSession, onOpen: onOpenPlan }} />
        </div>
      </div>
    </div>
  );
}

/** The lists, or the page's loading, failed or empty state. */
function PlansBody({ read, onNewPlan, lists }: {
  read: PlanRead<Plan[]>;
  onNewPlan: () => void;
  lists: Omit<PlansListsProps, "plans">;
}) {
  if (read.failed) return <LoadFailed what="your plans" onRetry={read.refresh} testId="plans-failed" />;
  if (read.loading) return <PlansSkeleton />;
  if (!read.data?.length) {
    return (
      <EmptyState title="No plans yet" testid="plans-empty"
        action={<button type="button" data-testid="plans-empty-new" className="btn btn--primary" onClick={onNewPlan}>New plan</button>} />
    );
  }
  return <PlansLists plans={read.data} {...lists} />;
}
