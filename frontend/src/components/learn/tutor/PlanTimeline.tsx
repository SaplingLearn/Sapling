"use client";
// The plan sidebar's sessions as a vertical timeline (board 13; owner,
// 2026-12-06: "make it more polished and interesting and not just text").
// Each session is a row: its node on a thin rail at the left edge (done ✓,
// today's ◉, later ○: StepGlyph) and "Session n"; no days and no "today"
// (owner, 2026-12-06: the rail, the nodes and the words). A row not raised shows its concepts as dots
// in their levels' colours with their count; the raised one lists them, each
// with the mastery ring (study/RoadmapParts) and its level in words. The rail
// is forest up to the last session done. The exam (or assignment) closes the
// timeline as a diamond with its name and countdown ("in 8 days", by the local day).
//
// No boxes (owner): no card under the raised session, no grey hover, and no
// mark beside it (owner, 2026-12-06: the expanded row is the one open). A
// hovered row's words turn semibold and dark and a later one's node forest.
import React from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/Button";
import { RoadmapRing } from "@/components/study/RoadmapParts";
import { SC } from "@/components/study/studyModel";
import { cn } from "@/lib/cn";
import { LEVEL_WORDS, levelFor, type SkillLevel } from "@/lib/levels";
import { useMotionPresets } from "@/lib/motion";
import { planConceptLevels, type SkillById } from "@/lib/plans/usePlans";
import type { Plan, PlanSession } from "@/lib/plans/types";
import { LEVEL_STATUS, levelFill } from "../plans/parts/levels";
import { StepGlyph, type StepState } from "./StepGlyph";
import { conceptCount, countdownWords, levelsLabel, sessionConcepts, type milestoneOf } from "./planSidebarModel";

/** One of today's concepts, as the session's loop has them. */
export type TodayRow = { nodeId: string; name: string; state: StepState };

/** What each row is: the one on screen (raised), done, today's, or later. */
export type RowRole = "viewed" | "done" | "today" | "later";
/** What the raised row shows: the live session, a finished one's transcript, a later one's preview. */
export type ViewMode = "live" | "transcript" | "preview";

/** What every row reads: the plan, the levels, the names, today's checklist and its controls. */
export type TimelineCtx = {
  plan: Plan;
  skillById: SkillById;
  nameOf: (conceptId: string) => string;
  todayRows: readonly TodayRow[];
  onRow?: (nodeId: string) => void;
  onStart?: (index: number) => void;
  startDisabled?: boolean;
};

// The row's two columns: the node on the rail, the words.
const GRID = "grid w-full grid-cols-[--spacing(4)_minmax(0,1fr)] items-start gap-x-2.5 text-left font-sans";
/** The rail's segment under a row, from its node's middle to the next row's
 *  (each row's node sits --spacing(4.5) under its top: py-2 and mt-0.5). */
const RAIL = "before:absolute before:top-4.5 before:-bottom-4.5 before:left-2 before:w-0.5 before:-translate-x-1/2 before:rounded-full before:content-['']";
/** Under the words: past the node. */
const BODY_INDENT = "pl-[calc(--spacing(4)+--spacing(2.5))]";

/** A session's concepts as dots in their levels' colours (filled once started,
 *  a ring for Not started); the row says their count and, for screen readers, their levels. */
export function ConceptDots({ levels }: { levels: readonly SkillLevel[] }) {
  if (levels.length === 0) return null;
  const label = levelsLabel(levels);
  return (
    <span title={label} data-testid="plan-sidebar-dots" className="inline-flex flex-wrap items-center gap-1">
      <span className="sr-only">{label}</span>
      {levels.map((level, i) => {
        const fill = levelFill(level);
        return (
          <i key={i} aria-hidden="true" data-level={level} style={{ borderColor: fill, background: level === "not_started" ? undefined : fill }}
            className="box-border block size-2 rounded-full border-[length:--spacing(0.375)]" />
        );
      })}
    </span>
  );
}

/** "Session 3". No day, no "today" (owner, 2026-12-06), and no length (owner, 2026-12-06): nothing in a session keeps time, so a minutes figure here tied into nothing. */
function HeadLine({ session, strong, ink }: { session: PlanSession; strong: boolean; ink: string }) {
  return (
    <span className="flex min-w-0 items-baseline">
      <b className={cn("min-w-0 truncate text-md transition-colors", strong ? "font-semibold text-text" : cn("font-medium", ink))}>
        Session {session.index}
      </b>
    </span>
  );
}

/** What a row's click does, for its name. */
const ROW_DOES: Record<Exclude<RowRole, "viewed">, string> = {
  done: "done. Open its conversation",
  today: "today’s. Go back to it",
  later: "later. See what it covers",
};
const NODE: Record<Exclude<RowRole, "viewed">, StepState> = { done: "done", today: "current", later: "todo" };

/** A row that is not raised: a button. Its concepts are dots and a count. */
function RowButton({ session, role, ctx, onClick }: { session: PlanSession; role: Exclude<RowRole, "viewed">; ctx: TimelineCtx; onClick: () => void }) {
  const active = !(role === "done" && !session.session_id);
  const concepts = sessionConcepts(session, ctx.plan, ctx.skillById, ctx.nameOf);
  const practice = session.kind === "practice_exam";
  return (
    <button type="button" data-testid={`plan-sidebar-open-${session.index}`} onClick={onClick} disabled={!active}
      className={cn(GRID, "group rounded-sm border-0 bg-transparent p-0", active ? "cursor-pointer" : "cursor-default")}>
      <StepGlyph state={NODE[role]} className={cn("relative z-1 mt-0.5 transition-colors", active && role === "later" && "group-hover:border-2 group-hover:border-brand-forest")} />
      <span className="flex min-w-0 flex-col gap-1">
        <HeadLine session={session} strong={role === "today"} ink={cn("text-text-dim", active && "group-hover:font-semibold group-hover:text-text")} />
        {(practice || concepts.length > 0) && (
          <span className={cn("flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm text-text-muted transition-colors", active && "group-hover:text-text-dim")}>
            {practice && <span>Practice exam</span>}
            <ConceptDots levels={concepts.map((c) => c.level)} />
            {concepts.length > 0 && <span>{conceptCount(concepts.length)}</span>}
          </span>
        )}
        <span className="sr-only">, {ROW_DOES[role]}</span>
      </span>
    </button>
  );
}

const RAISED_SAYS: Record<ViewMode, string> = { live: "now", transcript: "done", preview: "later" };

/** The raised row's head: its node and "Session n" in full ink. */
function RaisedHead({ session, mode }: { session: PlanSession; mode: ViewMode }) {
  const node: StepState = mode === "transcript" ? "done" : mode === "live" ? "current" : "todo";
  return (
    <div className={GRID}>
      <StepGlyph state={node} className={cn("relative z-1 mt-0.5", node === "todo" && "border-text-dim")} />
      <span className="flex min-w-0 flex-col gap-1">
        <HeadLine session={session} strong ink="text-text" />
        {session.kind === "practice_exam" && <span className="text-sm text-text-muted">Practice exam</span>}
        <span className="sr-only">, {RAISED_SAYS[mode]}</span>
      </span>
    </div>
  );
}

/** One concept's face: the mastery ring, the name, the level in its ink (and, today, where the session is). */
function ConceptFace({ name, level, score, step }: { name: string; level: SkillLevel; score: number | null; step?: StepState }) {
  const st = LEVEL_STATUS[level];
  const now = step === "current" || step === "checking";
  return (
    <>
      {/* the Study hub's ring, a size down to sit beside a sidebar row, without its tick: the row says "Done" (owner, 2026-12-06) */}
      <span className="contents [&>span]:size-5.5 [&_svg]:size-5.5"><RoadmapRing concept={{ st, m: Math.round((score ?? 0) * 100) }} check={false} /></span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className={cn("truncate text-md leading-tight transition-colors", now ? "font-semibold text-text" : step === "done" ? "text-text-dim" : "text-text")}>{name}</span>
        <span className="text-xs leading-snug">
          <span style={{ color: SC[st] }}>{LEVEL_WORDS[level]}</span>
          {step && step !== "todo" && <span className={now ? "font-semibold text-accent" : "text-text-muted"}> · {STEP_SAYS[step]}</span>}
          {step === "todo" && <span className="sr-only">, to do</span>}
        </span>
      </span>
    </>
  );
}
const STEP_SAYS: Record<Exclude<StepState, "todo">, string> = { current: "Now", checking: "Checking", done: "Done" };

const ITEM = "flex w-full items-center gap-2.5 py-1 text-left font-sans";

/** One of today's concepts: the pill id and state the journeys read; a button when the host takes a click. */
function TodayItem({ row, level, score, onRow }: { row: TodayRow; level: SkillLevel; score: number | null; onRow?: (nodeId: string) => void }) {
  const now = row.state === "current" || row.state === "checking";
  const face = <ConceptFace name={row.name} level={level} score={score} step={row.state} />;
  return (
    <li data-testid={`tutor-plan-pill-${row.nodeId}`} data-state={row.state} aria-current={now ? "step" : undefined} className={cn(!onRow && ITEM)}>
      {onRow ? (
        <button type="button" data-testid={`plan-sidebar-row-${row.nodeId}`} onClick={() => onRow(row.nodeId)}
          className={cn(ITEM, "cursor-pointer rounded-sm border-0 bg-transparent px-0 hover:[&_.truncate]:text-text")}>{face}</button>
      ) : face}
    </li>
  );
}

/** Under the raised row: the live one's concepts as today's checklist; a
 *  finished or later one's concepts; a later one's Start now. */
function RaisedBody({ session, mode, ctx }: { session: PlanSession; mode: ViewMode; ctx: TimelineCtx }) {
  const { plan, skillById, nameOf, todayRows, onRow, onStart, startDisabled } = ctx;
  const live = mode === "live";
  const levels = new Map(planConceptLevels(todayRows.map((r) => r.nodeId), plan, skillById, nameOf).map((c) => [c.id, c]));
  const concepts = live ? [] : sessionConcepts(session, plan, skillById, nameOf);
  return (
    <div className={cn(BODY_INDENT, "flex flex-col gap-1 pt-2")}>
      {live ? todayRows.length > 0 && (
        <ol aria-label="Today’s concepts" className="m-0 flex list-none flex-col p-0">
          {todayRows.map((r) => (
            <TodayItem key={r.nodeId} row={r} onRow={onRow} level={levels.get(r.nodeId)?.level ?? levelFor(null)} score={levels.get(r.nodeId)?.score ?? null} />
          ))}
        </ol>
      ) : concepts.length > 0 && (
        <ul aria-label={`Session ${session.index}’s concepts`} className="m-0 flex list-none flex-col p-0">
          {concepts.map((c) => <li key={c.id} className={ITEM}><ConceptFace name={c.name} level={c.level} score={c.score} /></li>)}
        </ul>
      )}
      {mode === "preview" && onStart && (
        <Button variant="link" data-testid={`plan-sidebar-start-${session.index}`} disabled={startDisabled} onClick={() => onStart(session.index)}
          className="mt-1 self-start font-semibold text-accent">
          Start session {session.index} now <Icon name="chev" size={14} />
        </Button>
      )}
    </div>
  );
}

/** One session on the timeline. The raised one's concepts expand under it
 *  (`collapse`) as the row raised before folds them away; reduced motion swaps
 *  them at once. `rail`: the segment down to the next row, forest once this
 *  session is done; none on the last row. */
export function SessionItem({ session, role, mode, rail, ctx, onClick }: {
  session: PlanSession; role: RowRole; mode: ViewMode; rail: "done" | "todo" | null; ctx: TimelineCtx; onClick: () => void;
}) {
  const m = useMotionPresets();
  const reduced = useReducedMotion() === true;
  const raised = role === "viewed";
  const body = raised && <RaisedBody session={session} mode={mode} ctx={ctx} />;
  return (
    <li data-testid={`plan-sidebar-session-${session.index}`} data-state={raised ? "current" : role === "later" ? "todo" : role}
      data-view={raised ? mode : undefined} aria-current={raised ? "step" : undefined}
      className={cn("relative py-2", rail && RAIL, rail === "done" ? "before:bg-brand-forest" : "before:bg-ink-300")}>
      {raised ? <RaisedHead session={session} mode={mode} /> : <RowButton session={session} role={role} ctx={ctx} onClick={onClick} />}
      {reduced ? body : (
        <AnimatePresence initial={false}>
          {body && <motion.div key="body" {...m.collapse}>{body}</motion.div>}
        </AnimatePresence>
      )}
    </li>
  );
}

/** The timeline's end: the exam (or assignment) as a diamond, its name and its countdown. */
export function Milestone({ milestone, today = new Date() }: { milestone: NonNullable<ReturnType<typeof milestoneOf>>; today?: Date }) {
  const words = countdownWords(milestone.date, today);
  return (
    <div data-testid="plan-sidebar-exam" className={cn(GRID, "py-2")}>
      <span aria-hidden="true" className="relative z-1 mt-0.5 grid size-4 place-items-center">
        <i className="block size-3 rotate-45 rounded-xs border-2 border-text bg-bg-panel" />
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="sr-only">{milestone.kind === "exam" ? "Exam" : "Assignment"}: </span>
        <b className="truncate text-md font-semibold text-text">{milestone.title}</b>
        {words && <span className="text-sm font-medium text-text-dim"><span className="sr-only">, </span>{words}</span>}
      </span>
    </div>
  );
}
