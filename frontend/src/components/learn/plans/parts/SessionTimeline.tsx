"use client";
// The plan's sessions as a small vertical timeline (board 1's "Toward the
// exam"): a node per session on a line, done filled with a check, the next
// one ringed, later ones hollow, and the exam's day last as a square. Each
// row reads "**Mon Dec 1** · Big-O notation"; the next session on its day
// reads "Today · Recursion and more".
import { motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { useMotionPresets } from "@/lib/motion";
import { fmtPlanDay, isPlanToday } from "@/lib/plans/usePlans";
import type { PlanSession, PlanTarget } from "@/lib/plans/types";

export type TimelineStep = "done" | "now" | "upcoming" | "exam";

const STEP: Record<PlanSession["state"], TimelineStep> = { done: "done", next: "now", upcoming: "upcoming" };

/** What a session covers, in a few words: "Practice exam", "Big-O notation",
 *  "Recursion and more"; "" when it names no concept. */
export function timelineTopic(session: Pick<PlanSession, "kind" | "concept_ids">, nameOf: (id: string) => string): string {
  if (session.kind === "practice_exam") return "Practice exam";
  const [first, ...rest] = session.concept_ids;
  if (!first) return "";
  return rest.length > 0 ? `${nameOf(first)} and more` : nameOf(first);
}

function Check() {
  return (
    <svg aria-hidden="true" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  );
}

const NODE: Record<TimelineStep, string> = {
  done: "border-brand-forest bg-brand-forest",
  now: "border-brand-forest shadow-[0_0_0_--spacing(0.75)_color-mix(in_srgb,var(--brand-forest)_20%,transparent)]",
  upcoming: "",
  exam: "rounded-[--spacing(1.25)] border-text text-text",
};

function Row({ step, day, topic, current }: { step: TimelineStep; day: string; topic: string; current: boolean }) {
  const m = useMotionPresets();
  return (
    <motion.li variants={m.list.item} data-testid="plan-timeline-step" data-step={step} aria-current={current ? "step" : undefined}
      className={cn("relative grid grid-cols-[--spacing(4.5)_minmax(0,1fr)] items-center gap-2.5 py-0.75 text-sm text-text-dim", step === "now" && "font-semibold text-text")}>
      <span className={cn("box-border grid size-4.5 place-items-center rounded-full border-2 border-border-strong bg-bg-panel text-text-on-fill", NODE[step])}>
        {step === "done" && <Check />}
      </span>
      <span className="min-w-0">
        {day === "Today" ? day : <b className="font-semibold text-text">{day}</b>}
        {topic && ` · ${topic}`}
      </span>
    </motion.li>
  );
}

export function SessionTimeline({ sessions, target, nameOf, today = new Date(), className, testId = "plan-timeline" }: {
  sessions: readonly PlanSession[];
  /** The plan's target: an exam's or assignment's day closes the timeline. */
  target: PlanTarget;
  nameOf: (conceptId: string) => string;
  today?: Date;
  className?: string;
  testId?: string;
}) {
  const m = useMotionPresets();
  const examDay = (target.kind === "exam" || target.kind === "assignment") && target.date ? target.date : null;
  return (
    <motion.ol aria-label="Sessions" data-testid={testId} variants={m.list.container} initial="hidden" animate="shown"
      className={cn("relative m-0 flex list-none flex-col p-0 before:absolute before:top-3 before:bottom-3 before:left-2 before:w-0.5 before:bg-border before:content-['']", className)}>
      {sessions.map((s) => {
        const step = STEP[s.state];
        const day = s.date ? fmtPlanDay(s.date, step === "now" ? today : null) : `Session ${s.index}`;
        return <Row key={s.index} step={step} day={day} topic={timelineTopic(s, nameOf)} current={step === "now"} />;
      })}
      {examDay && <Row key="exam" step="exam" day={fmtPlanDay(examDay, isPlanToday(examDay, today) ? today : null)} topic={target.title} current={false} />}
    </motion.ol>
  );
}
