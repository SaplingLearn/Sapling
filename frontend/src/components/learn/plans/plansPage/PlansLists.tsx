"use client";
// Plans (board 10): the two lists under the header. "In progress" is a
// two-column grid of cards, "Finished" one bordered list of rows (finished
// and stopped plans). Both stagger in on first show; the course filter
// re-lays them (the shown ones glide, the hidden ones fade out).
import React, { useId } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { Plan } from "@/lib/plans/types";
import { EndedRow } from "./EndedRow";
import type { PlanLookup } from "./lookup";
import { filterPlans, plansCount } from "./model";
import { itemMotion, usePlansMove, type PlansMove } from "./move";
import { PlanCard } from "./PlanCard";
import { SECTION_HINT, SECTION_LABEL } from "../../tutor/sectionLabel";

export type PlansListsProps = {
  plans: readonly Plan[];
  filter: string;
  /** The filtered course's code, for the line a filter with nothing shows. */
  filterCode: string | null;
  lookup: PlanLookup;
  today: Date;
  onStart: (planId: string, index: number) => Promise<void>;
  onOpen: (plan: Plan) => Promise<void>;
};

export function PlansLists({ plans, filter, filterCode, lookup, today, onStart, onOpen }: PlansListsProps) {
  const move = usePlansMove();
  const shown = filterPlans(plans, filter);
  const active = shown.filter((p) => p.status === "active");
  const ended = shown.filter((p) => p.status !== "active");
  return (
    <motion.div variants={move.list.container} initial="hidden" animate="shown" className="relative flex flex-col gap-7.5">
      <AnimatePresence mode="popLayout">
        {active.length > 0 && (
          <Section key="active" title="In progress" count={active.length} move={move} testId="plans-active">
            <motion.div variants={move.list.container} className="relative grid grid-cols-2 gap-4 max-md:grid-cols-1">
              <AnimatePresence mode="popLayout">
                {active.map((p) => (
                  <PlanCard key={p.id} plan={p} course={lookup.courseOf(p.course_id)} levels={lookup.levelsOf(p)} ready={lookup.readyOf(p)}
                    today={today} move={move} onStart={onStart} onOpen={onOpen} />
                ))}
              </AnimatePresence>
            </motion.div>
          </Section>
        )}
        {ended.length > 0 && (
          <Section key="ended" title="Finished" count={ended.length} move={move} testId="plans-finished">
            <motion.ul variants={move.list.container} className="relative m-0 flex list-none flex-col overflow-hidden rounded-lg border border-border bg-bg-panel p-0">
              <AnimatePresence mode="popLayout">
                {ended.map((p) => (
                  <EndedRow key={p.id} plan={p} course={lookup.courseOf(p.course_id)} levels={lookup.levelsOf(p)} ready={lookup.readyOf(p)}
                    move={move} />
                ))}
              </AnimatePresence>
            </motion.ul>
          </Section>
        )}
        {shown.length === 0 && (
          <motion.p key="none" {...itemMotion(move)} data-testid="plans-none" className="m-0 text-md text-text-muted">
            {filterCode ? `No plans for ${filterCode} yet.` : "No plans here yet."}
          </motion.p>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/** A list's section: its micro-label head with the count beside it. */
function Section({ ref, title, count, move, testId, children }: {
  title: string; count: number; move: PlansMove; testId: string; children: React.ReactNode;
  /** AnimatePresence's popLayout measures the section through it. */
  ref?: React.Ref<HTMLElement>;
}) {
  const headId = useId();
  return (
    <motion.section ref={ref} {...itemMotion(move)} aria-labelledby={headId} data-testid={testId} className="flex flex-col">
      <div className="mb-3 flex min-h-7 items-baseline gap-2.5">
        <h2 id={headId} className={SECTION_LABEL}>{title}</h2>
        <span className={SECTION_HINT}>{plansCount(count)}</span>
      </div>
      {children}
    </motion.section>
  );
}
