"use client";
// Plans (board 10): an active plan's card. Its course, the target's title
// and meta line; the readiness squares on the right; the sessions' bar; the
// next session's start and Open (a text action that goes into the plan: its
// next session, started or resumed). The card whose next session is today wears
// the forest border (no gradient, ever).
import { useId, useState, type Ref } from "react";
import { motion } from "framer-motion";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import type { ConceptLevel } from "@/lib/plans/usePlans";
import type { Plan } from "@/lib/plans/types";
import { CourseTag } from "../parts/CourseTag";
import { ReadinessKey } from "../parts/ReadinessKey";
import { SessionSegments } from "../parts/SessionSegments";
import { SectionAction } from "../../tutor/SectionAction";
import { PlanGlyph } from "../../tutor/TutorIcons";
import type { PlanCourse } from "../pageProps";
import { isPlanNow, planMeta, startAction, type StartAction } from "./model";
import { itemMotion, type PlansMove } from "./move";

import { Button } from "@/components/ui";
export type PlanCardProps = {
  plan: Plan;
  course: PlanCourse | undefined;
  levels: ConceptLevel[];
  ready: number;
  today: Date;
  move: PlansMove;
  onStart: (planId: string, index: number) => Promise<void>;
  onOpen: (plan: Plan) => Promise<void>;
  /** AnimatePresence's popLayout measures the card through it. */
  ref?: Ref<HTMLElement>;
};

export function PlanCard({ ref, plan, course, levels, ready, today, move, onStart, onOpen }: PlanCardProps) {
  const titleId = useId();
  const now = isPlanNow(plan, today);
  return (
    <motion.article ref={ref} {...itemMotion(move)} aria-labelledby={titleId} data-testid={`plans-active-${plan.id}`} data-now={now || undefined}
      className={cn("card flex flex-col gap-4 px-5.5 py-5", now && "border-brand-forest shadow-[inset_0_0_0_--spacing(0.25)_var(--brand-forest)]")}>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-4">
        <div className="min-w-0">
          {course && <CourseTag code={course.code} color={course.color} testId={`plans-course-${plan.id}`} />}
          <h3 id={titleId} className="h-serif mt-1.5 mb-0 text-2xl leading-[1.2] text-text [overflow-wrap:anywhere]">{plan.target.title}</h3>
          <p className="mt-1 mb-0 text-md text-text-dim">{planMeta(plan)}</p>
        </div>
        <div className="flex flex-col items-end gap-1.5 text-sm font-semibold whitespace-nowrap text-text-dim">
          <ReadinessKey concepts={levels} legend={false} squaresClassName="max-w-30 justify-end" testId={`plans-readiness-${plan.id}`} />
          <span data-testid={`plans-ready-${plan.id}`}>{ready} of {levels.length} ready</span>
        </div>
      </div>
      <SessionSegments sessions={plan.sessions} today={today} testId={`plans-segments-${plan.id}`} />
      <CardFoot plan={plan} titleId={titleId} action={startAction(plan, today)} onStart={onStart} onOpen={onOpen} />
    </motion.article>
  );
}

/** The footer: the next session's start and Open (an inline line when either is refused). */
function CardFoot({ plan, titleId, action, onStart, onOpen }: {
  plan: Plan; titleId: string; action: StartAction | null;
  onStart: PlanCardProps["onStart"]; onOpen: PlanCardProps["onOpen"];
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const run = async (go: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await go();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3.5">
      <div className="flex flex-wrap items-center gap-3">
        {action && (
          <Button data-testid={`plans-start-${plan.id}`} variant={action.primary ? "primary" : "secondary"}
            aria-describedby={titleId} disabled={busy} aria-busy={busy || undefined} onClick={() => void run(() => onStart(plan.id, action.index))}>
            {action.label}
            {action.primary && <Icon name="chev" size={13} />}
          </Button>
        )}
        <SectionAction icon={<PlanGlyph size={16} />} label="Open" onClick={() => void run(() => onOpen(plan))} testId={`plans-open-${plan.id}`}
          describedBy={titleId} disabled={busy} />
      </div>
      {failed && (
        <p role="alert" data-testid={`plans-start-error-${plan.id}`} className="m-0 text-sm text-err">
          Couldn&apos;t start that session. Try again.
        </p>
      )}
    </div>
  );
}
