"use client";
// A plan session's own sidebar (board 13; docs/design/tutor-plans-hierarchy.md
// rule 5), in place of the Tutor sidebar: "‹ Tutor" (back to the Tutor's home;
// the top bar's breadcrumb goes to the course); the plan's title; right under
// it where the plan stands, one quiet line, "0 of 12 concepts ready · Session
// 2 of 4" (owner, 2026-12-06: at the foot no one looked, and a ring, bar or
// dots row there only repeated the sessions' dots); then the sessions as a timeline (PlanTimeline.tsx: done ✓,
// today's ◉, later ○, each with its day and its concepts as dots in their
// levels' colours), the one on screen expanded with its concepts' mastery
// rings; the exam last, with its countdown.
//
// Every session is a row to click (owner, 2026-12-05): a finished one opens
// its conversation, today's goes back to it, a later one is raised to show
// what it covers with a Start now (a plan's later session may start early).
// The raised row is the one on screen: the live session holds today's
// checklist (each concept's level, and Now / Checking / Done). No minutes (owner, 2026-12-06).
// No boxes (owner, 2026-12-06): the raised row is the expanded one, with no
// card and no mark beside it; a hover darkens the row's ink, never a grey box.
//
// It is the Tutor sidebar's width (SIDEBAR_W, owner 2026-12-06: the two are
// one width and neither is resizable). With an artifact open beside
// the session it folds to an icon rail (board 4): back, and today's concepts
// as their marks. No "Details" (owner, 2026-12-06): the
// raised session already lists today's concepts.
import React, { useState } from "react";
import { motion } from "framer-motion";
import { Icon } from "@/components/Icon";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/lib/cn";
import { useMotionPresets } from "@/lib/motion";
import { nextSession, type SkillById } from "@/lib/plans/usePlans";
import type { Plan, PlanSession } from "@/lib/plans/types";
import { Milestone, SessionItem, type RowRole, type TimelineCtx, type TodayRow } from "./PlanTimeline";
import { STEP_WORDS, StepGlyph } from "./StepGlyph";
import { conceptCount, milestoneOf, planReadiness, sessionsLine, type PlanReadiness } from "./planSidebarModel";
import { metaLine } from "./sidebarModel";
import { RAIL_W, SIDEBAR_W } from "./useTutorLayout";

export type { TodayRow } from "./PlanTimeline";

export type PlanSidebarProps = {
  plan: Plan;
  /** Today's concepts, in order. */
  todayRows: readonly TodayRow[];
  /** An artifact is open beside the session: the icon rail. */
  folded: boolean;
  /** "‹ Tutor": the Tutor's home. */
  onBack: () => void;
  /** Where back goes, its words ("Tutor"). */
  backLabel: string;
  /** A click on one of today's concepts; absent, they are not buttons. */
  onRow?: (nodeId: string) => void;
  /** A concept's name by id (the other sessions' concepts). */
  nameOf: (conceptId: string) => string;
  /** The course graph's beliefs ("2 of 6 concepts ready"). */
  skillById: SkillById;
  /** The plan session on screen (1-based); absent, the plan's next one. */
  sessionIndex?: number;
  /** The session on screen is going on (false: a finished one's transcript). */
  live?: boolean;
  /** A finished session's row: open its conversation. */
  onOpenDone?: (session: PlanSession) => void;
  /** Start session `index`, or go back to it when it is open. */
  onStart?: (index: number) => void;
  /** A start is under way. */
  startDisabled?: boolean;
};

export function PlanSidebar(props: PlanSidebarProps) {
  const m = useMotionPresets();
  // The first render shows the sidebar as it is; a fold or unfold fades its
  // content in (state derived from props, set during render).
  const [seen, setSeen] = useState({ folded: props.folded, changed: false });
  if (seen.folded !== props.folded) setSeen({ folded: props.folded, changed: true });
  const animate = seen.changed || seen.folded !== props.folded;
  const { folded } = props;
  const width = folded ? RAIL_W : SIDEBAR_W;
  return (
    // The width tweens as it folds and unfolds.
    <div style={{ width }}
      className="relative flex min-h-0 shrink-0 transition-[width] duration-[var(--dur)] ease-[var(--ease)] motion-reduce:transition-none">
      <aside aria-label={`${props.plan.target.title} plan`} data-testid="plan-sidebar" data-folded={folded ? "true" : "false"}
        className="flex min-h-0 w-full overflow-hidden border-r border-r-border bg-bg-subtle">
        <motion.div key={folded ? "rail" : "full"} {...m.fade} initial={animate ? m.fade.initial : false}
          style={{ width }} className="flex min-h-0 shrink-0 flex-col">
          {folded ? <FoldedRail {...props} /> : <FullSidebar {...props} />}
        </motion.div>
      </aside>
    </div>
  );
}

function FullSidebar(props: PlanSidebarProps) {
  const { plan, onBack, backLabel, skillById, nameOf, todayRows, onRow, onStart, startDisabled, sessionIndex, live = true } = props;
  const onScreen = (sessionIndex ? plan.sessions.find((s) => s.index === sessionIndex) : null) ?? nextSession(plan);
  // today's: the live one on screen, else the plan's next
  const today = live ? onScreen : nextSession(plan);
  // A later session raised to see what it covers, forgotten whenever the
  // session on screen changes (it used to come back with that session).
  const on = onScreen?.index ?? null;
  const [preview, setPreview] = useState<{ on: number | null; index: number | null }>({ on, index: null });
  if (preview.on !== on) setPreview({ on, index: null });
  const previewIndex = preview.on === on ? preview.index : null;
  const viewed = plan.sessions.find((s) => s.index === previewIndex) ?? onScreen;
  const milestone = milestoneOf(plan);
  const ctx: TimelineCtx = { plan, skillById, nameOf, todayRows, onRow, onStart, startDisabled };
  const roleOf = (s: PlanSession): RowRole =>
    s === viewed ? "viewed" : s.state === "done" ? "done" : s === today ? "today" : "later";
  const click = (s: PlanSession) => {
    const role = roleOf(s);
    if (s === onScreen) setPreview({ on, index: null }); // the one on screen, under a preview: nothing to load
    else if (role === "done") props.onOpenDone?.(s);
    else if (role === "today") props.onStart?.(s.index);
    else setPreview({ on, index: s.index });
  };
  const last = plan.sessions.length - 1;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-3 pt-4 pb-4 [scrollbar-width:thin]">
      <button type="button" data-testid="plan-sidebar-back" onClick={onBack} aria-label={`Back to ${backLabel}`}
        className="inline-flex cursor-pointer items-center gap-1 self-start rounded-sm border-0 bg-transparent px-1.5 font-sans text-md text-text-dim transition-colors hover:text-text">
        <Icon name="chev-left" size={14} /> {backLabel}
      </button>
      <h2 className="h-serif m-0 px-2 text-2xl leading-[1.15] font-medium tracking-[-0.01em]">{plan.target.title}</h2>
      <ReadinessLine readiness={planReadiness(plan, skillById)} />
      {/* No "Sessions" heading (owner, 2026-12-06): the list speaks for itself; its name is for screen readers. */}
      <div className="mt-2 pl-2">
        <ol aria-label="Sessions" className="m-0 flex list-none flex-col p-0">
          {plan.sessions.map((s, i) => (
            <SessionItem key={s.index} session={s} role={roleOf(s)} ctx={ctx} onClick={() => click(s)}
              rail={i < last || milestone ? (s.state === "done" ? "done" : "todo") : null}
              mode={s !== onScreen ? "preview" : live ? "live" : "transcript"} />
          ))}
        </ol>
        {milestone && <Milestone milestone={milestone} />}
      </div>
    </div>
  );
}

// No boxes (owner, 2026-12-06): a hover darkens the ink; the current concept has a forest bar at its edge.
/** Where the plan stands, under its title: "0 of 12 concepts ready · Session 2 of 4". */
function ReadinessLine({ readiness }: { readiness: PlanReadiness }) {
  const { ready, total } = readiness;
  return (
    <p data-testid="plan-sidebar-progress" className="m-0 -mt-2 px-2 text-sm text-text-muted">
      {metaLine(total > 0 ? `${ready} of ${conceptCount(total)} ready` : null, sessionsLine(readiness))}
    </p>
  );
}

const RAIL_BUTTON = "inline-grid size-7.5 cursor-pointer place-items-center rounded-sm border-0 bg-transparent text-text-dim transition-colors hover:text-text";

/** Board 4: back, and today's concepts as their marks (named on hover and focus). */
function FoldedRail({ todayRows, onRow, onBack, backLabel }: PlanSidebarProps) {
  return (
    <div className="flex flex-1 flex-col items-center gap-1.5 py-4">
      <Tooltip content={`Back to ${backLabel}`}>
        <button type="button" data-testid="plan-sidebar-back" onClick={onBack} aria-label={`Back to ${backLabel}`} className={RAIL_BUTTON}>
          <Icon name="chev-left" size={14} />
        </button>
      </Tooltip>
      <span aria-hidden="true" className="my-1.5 h-px w-5 bg-border" />
      {todayRows.map((r) => {
        const now = r.state === "current" || r.state === "checking";
        const common = {
          "data-state": r.state, "aria-current": now ? ("step" as const) : undefined,
          "aria-label": `${r.name}, ${STEP_WORDS[r.state]}`,
          className: cn("relative grid h-8.5 w-10 place-items-center rounded-sm border-0 bg-transparent",
            now && "before:absolute before:inset-y-2 before:left-0 before:w-0.5 before:rounded-full before:bg-brand-forest before:content-['']"),
        };
        return (
          <Tooltip key={r.nodeId} content={r.name}>
            {onRow
              ? <button type="button" data-testid={`tutor-plan-pill-${r.nodeId}`} {...common} className={cn(common.className, "cursor-pointer")} onClick={() => onRow(r.nodeId)}><StepGlyph state={r.state} /></button>
              : <span role="img" tabIndex={0} data-testid={`tutor-plan-pill-${r.nodeId}`} {...common}><StepGlyph state={r.state} /></span>}
          </Tooltip>
        );
      })}
    </div>
  );
}
