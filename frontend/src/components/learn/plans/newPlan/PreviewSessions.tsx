"use client";
// "Your plan"'s sessions: a row per session (its day, "Session 2", the level
// dots and the concepts it covers), then the target's own day. Rows that stay
// glide to their new place; rows that come or go fade and collapse.
import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/cn";
import { useMotionPresets } from "@/lib/motion";
import { levelFor } from "@/lib/levels";
import type { PlanSession, PlanTarget } from "@/lib/plans/types";
import { isPlanToday } from "@/lib/plans/usePlans";
import { DateBlock } from "../parts/DateBlock";
import { LevelDots } from "../parts/LevelDots";
import { TargetIcon } from "./bits";
import { sessionHead, sessionTopic } from "./model";

/** A session with no planned day: its number in the date tile's place. */
function NumberBlock({ index }: { index: number }) {
  return (
    <span aria-hidden="true" className="box-border grid h-10 w-9.5 place-items-center rounded-md bg-bg-subtle text-lg font-bold text-text">{index}</span>
  );
}

function Row({ lead, head, today, children, testId }: { lead: React.ReactNode; head: string; today?: boolean; children: React.ReactNode; testId: string }) {
  return (
    <div data-testid={testId} className="grid grid-cols-[--spacing(9.5)_minmax(0,1fr)] items-center gap-x-3 py-1.75">
      {lead}
      <span className="flex min-w-0 flex-col gap-0.75">
        <span className={cn("text-xs font-semibold text-text-muted", today && "text-sap-700")}>{head}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-md font-semibold text-text">{children}</span>
      </span>
    </div>
  );
}

export function PreviewSessions({ sessions, target, readiness, nameOf, today }: {
  sessions: readonly PlanSession[];
  target: PlanTarget;
  /** Belief per concept ("Where you start"). */
  readiness: Record<string, number | null>;
  nameOf: (id: string) => string;
  today: Date;
}) {
  const m = useMotionPresets();
  const glide = !useReducedMotion();
  const examDay = target.date && (target.kind === "exam" || target.kind === "assignment") ? target.date : null;
  const item = { ...m.collapse, layout: glide ? ("position" as const) : false };
  return (
    <ol data-testid="new-plan-sessions" className="m-0 flex list-none flex-col p-0">
      <AnimatePresence initial={false}>
        {sessions.map((s) => {
          const isToday = !!s.date && isPlanToday(s.date, today);
          const topic = sessionTopic(s, nameOf);
          return (
            <motion.li key={`s${s.index}`} {...item} aria-current={isToday ? "step" : undefined} className="border-t border-border first:border-t-0">
              <Row testId={`new-plan-session-${s.index}`} head={sessionHead(s, today)} today={isToday}
                lead={s.date ? <DateBlock date={s.date} state={isToday ? "today" : "default"} /> : <NumberBlock index={s.index} />}>
                <LevelDots levels={s.concept_ids.map((id) => levelFor(readiness[id] ?? null))} />
                <span className="truncate" title={topic}>{topic}</span>
              </Row>
            </motion.li>
          );
        })}
        {examDay && (
          <motion.li key="target" {...item} className="border-t border-border first:border-t-0">
            <Row testId="new-plan-session-target" head={`The ${target.kind}`} lead={<DateBlock date={examDay} state="exam" />}>
              <TargetIcon kind={target.kind} />
              <span className="truncate">{target.title}</span>
            </Row>
          </motion.li>
        )}
      </AnimatePresence>
    </ol>
  );
}
