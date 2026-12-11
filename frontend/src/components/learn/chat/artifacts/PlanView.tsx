"use client";
// Today's plan (Tutor plans board 2, docs/design/tutor-plans/hf-2-today.dc.html):
// the plan artifact a session opens in its pane. The header (the title and
// what today holds; a plan-less session's goal as a chip over it: a plan
// session's top bar already names its plan and session), the session's four
// steps, then the route: today's concepts as numbered stops on a line, the one
// being taught as the large card, the others compact, the ones passed checked,
// and Wrap up at the end. A session that belongs to a plan closes with the
// plan's goal strip. Nothing here is due.
//
// The route moves: when the session moves on, the large card shrinks into a
// compact stop and the next one grows (framer `layout`), and the stops stagger
// in once when the view first shows. Reduced motion: no movement.
import React from "react";
import { motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/cn";
import { useMotionPresets } from "@/lib/motion";
import { Icon } from "@/components/Icon";
import { Chip } from "@/components/ui";
import type { Plan, PlanSession } from "@/lib/plans/types";
import { ConceptRing, conceptStatus, tierInk } from "../ConceptTile";
import { meterTier } from "../../tutor/TutorPages";
import { planGoalReason, planKindLabel } from "../../planLabels";
import type { Artifact, ConceptRow, PlanStage } from "./model";

type PlanArtifact = Extract<Artifact, { kind: "plan" }>;

/** The plan this session belongs to (lib/plans/types.ts), as
 *  `tutor/useSessionPlan.ts` reads it. A session no plan runs has none: the
 *  view then has no goal strip. */
export type PlanContext = {
  plan: Pick<Plan, "target" | "concept_ids" | "sessions">;
  /** This session's entry in `plan.sessions` (1-based `index`). */
  session: Pick<PlanSession, "index">;
  /** The plan's concepts: each one's name and skill, off the course graph. */
  concepts: ReadonlyMap<string, { name: string; score: number | null }>;
};

export const PLAN_COPY = {
  title: "Today’s plan",
  route: "Today’s concepts",
  steps: "Session steps",
  here: "You’re here",
  upFirst: "Up first",
  upNext: "Up next",
  wrap: "Wrap up",
  wrapLine: "A few lines on what moved today, and what the next session picks up.",
  wrapNow: "That’s every concept. Wrap up when you’re ready.",
  checked: "Checked.",
  unchecked: "No question was ready, so it wasn’t checked.",
  fromCheckIn: "picked from your check-in",
  concepts: (n: number) => (n === 1 ? "1 concept" : `${n} concepts`),
  ready: (ready: number, of: number, today: number) => `${ready} of ${of} ready${today > 0 ? ` · ${today} more today` : ""}`,
  /** A goal concept's state in words: its bar's fill is not the only channel. */
  goalState: { ready: "ready", today: "in today’s plan", todo: "not yet" } as Record<string, string>,
};

/** Why a concept is on today's route, when the plan has no goal reason for it. */
const KIND_LINE: Record<string, string> = {
  review: "You’ve had this before. A few questions keep it solid.",
  sibling: "Close to today’s new material. Practising both keeps them apart.",
  started: "You’ve made a start on this. We pick it up from there.",
  new: "New today. We start from the idea itself.",
};
const reasonOf = (r: ConceptRow) => planGoalReason(r.reason ?? undefined) ?? (r.kind ? KIND_LINE[r.kind] : undefined) ?? null;

const passed = (r: ConceptRow) => r.state === "done" || r.state === "skipped";

/** The stage the rows say the session is at, when the artifact does not carry one. */
function stageOf(a: PlanArtifact): PlanStage {
  if (a.stage) return a.stage;
  if (a.rows.some((r) => r.state === "now")) return "learn";
  return a.rows.every(passed) ? "wrap" : "plan";
}

type StepState = "done" | "now" | "todo";
const STAGE_AT: Record<PlanStage, number> = { plan: 1, learn: 2, wrap: 3, closed: 4 };

/** The session's four steps (Check-in, Plan, Learn, Wrap up): done, now or to do. */
function stepsOf(stage: PlanStage, rows: readonly ConceptRow[], checkIn: boolean) {
  const at = STAGE_AT[stage];
  const state = (i: number): StepState => (i < at ? "done" : i === at ? "now" : "todo");
  const n = rows.length;
  const through = rows.filter(passed).length;
  const notes: Record<StepState, string>[] = [
    { done: checkIn ? "done" : "skipped", now: "now", todo: "first" },
    { done: PLAN_COPY.concepts(n), now: PLAN_COPY.concepts(n), todo: "next" },
    { done: `${through} of ${n} done`, now: `${through} of ${n} done`, todo: "next" },
    { done: "done", now: "now", todo: "at the end" },
  ];
  return (["Check-in", "Plan", "Learn", "Wrap up"] as const).map((label, i) => ({
    key: ["checkin", "plan", "learn", "wrap"][i], label, state: state(i), note: notes[i][state(i)],
    fill: i === 2 && n > 0 ? through / n : 0,
  }));
}

function Steps({ steps }: { steps: ReturnType<typeof stepsOf> }) {
  return (
    <ol aria-label={PLAN_COPY.steps} data-testid="plan-steps" className="m-0 grid list-none grid-cols-4 gap-1.5 p-0">
      {steps.map((s) => (
        // No aria-current here: the route's stop is the plan's current step, and the header's stepper the session's.
        <li key={s.key} data-testid={`plan-step-${s.key}`} data-state={s.state}
          className="flex min-w-0 flex-col gap-1.5 text-md text-text-muted">
          <span aria-hidden="true" className={cn("relative block h-1.5 overflow-hidden rounded-full",
            s.state === "done" ? "bg-brand-forest" : s.state === "now" ? "bg-accent-soft" : "bg-bg-soft")}>
            {s.state === "now" && s.fill > 0 && <i className="absolute inset-y-0 left-0 bg-brand-forest" style={{ width: `${Math.round(s.fill * 100)}%` }} />}
          </span>
          <b className={cn("font-semibold", s.state === "todo" ? "text-text-muted" : "text-text")}>{s.label}</b>
          <span className="[overflow-wrap:anywhere]">{s.note}</span>
        </li>
      ))}
    </ol>
  );
}

/** A stop's marker on the line: a check once passed, its number otherwise. */
function Node({ state, n, end = false }: { state: "done" | "skipped" | "now" | "todo"; n: number; end?: boolean }) {
  return (
    <span aria-hidden="true" className={cn("relative z-(--z-raised) mt-2.5 grid size-8 place-items-center rounded-full border-2 text-md font-bold tabular-nums",
      end && "border-dashed",
      state === "done" && "border-brand-forest bg-brand-forest text-text-on-fill",
      state === "skipped" && "border-border-strong bg-bg-soft text-text-muted",
      state === "now" && "border-brand-forest bg-bg-panel text-sap-900 ring-[length:--spacing(1.25)] ring-accent-soft",
      state === "todo" && "border-border-strong bg-bg-panel text-text-dim")}>
      {state === "done" ? <Icon name="check" size={14} /> : end ? <Icon name="art-check" size={14} /> : n}
    </span>
  );
}

/** The line from a stop down to the next: travelled once passed. */
function Rail({ travelled }: { travelled: boolean }) {
  return <span aria-hidden="true" className={cn("absolute top-8.5 -bottom-8.5 left-3.75 w-0.5", travelled ? "bg-brand-forest" : "bg-border-strong")} />;
}

function KindTag({ kind }: { kind: string | null | undefined }) {
  const label = kind ? planKindLabel(kind) : null;
  if (!label) return null;
  return (
    <Chip variant={kind === "new" ? "accent" : "neutral"}
      className={cn("h-6 px-2.5 py-0 text-sm font-semibold whitespace-nowrap", kind === "new" ? "border-transparent text-sap-900" : "border-border-strong bg-bg-panel")}>
      {label}
    </Chip>
  );
}

/** The ring and the level, in the tier's ink. */
function Facts({ score, ladder }: { score: number | null; ladder: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-md">
      <ConceptRing score={score} ladder={ladder} />
      <span className={cn("font-semibold", tierInk(score, ladder))}>{conceptStatus(score, ladder)}</span>
    </div>
  );
}

const CARD = "flex min-w-0 flex-col rounded-lg border font-sans";

/** How a stop moves: `layout` off under reduced motion, on the presets' base transition. */
type Move = { layout: boolean; transition: ReturnType<typeof useMotionPresets>["transition"]["base"] };

/** One concept's card: large while it is the one being taught (or up first),
 *  compact before it, dashed once passed. */
function StopCard({ r, big, label, ladder, move }: { r: ConceptRow; big: boolean; label: string | null; ladder: boolean; move: Move }) {
  const reason = reasonOf(r);
  const past = passed(r);
  return (
    <motion.div layout={move.layout} transition={move.transition} className={cn(CARD,
      big ? "gap-3.5 border-[length:--spacing(0.375)] border-brand-forest bg-bg-panel px-5.5 py-5 shadow-md"
        : past ? "gap-1.5 border-dashed border-border bg-transparent px-4 py-2.5"
          : "gap-2.5 border-border bg-bg-panel px-4.5 py-3.5")}>
      <motion.div layout={move.layout && "position"} transition={move.transition} className="flex flex-wrap items-center gap-2.5">
        <h4 className={cn("m-0 min-w-0 [overflow-wrap:anywhere]", big ? "h-serif text-2xl" : past ? "text-base font-semibold text-text-dim" : "text-lg font-semibold text-text")}>{r.name}</h4>
        <KindTag kind={r.kind} />
        {label && <span className="ml-auto text-sm font-bold tracking-[0.05em] text-brand-forest uppercase">{label}</span>}
      </motion.div>
      <motion.div layout={move.layout && "position"} transition={move.transition} className="flex flex-col gap-2.5">
        {r.state === "done" && <p className="m-0 text-md text-text-dim">{PLAN_COPY.checked} <span className={cn("font-semibold", tierInk(r.score, ladder))}>{conceptStatus(r.score, ladder)}</span></p>}
        {r.state === "skipped" && <p className="m-0 text-md text-text-dim">{PLAN_COPY.unchecked}</p>}
        {!past && reason && <p className="m-0 text-md leading-normal text-text-dim">{reason}</p>}
        {!past && <Facts score={r.score} ladder={ladder} />}
      </motion.div>
    </motion.div>
  );
}

/** The stop the large card is: the concept being taught, else (before the
 *  plan starts, or between concepts) the first still to come. */
function focusOf(rows: readonly ConceptRow[], stage: PlanStage): { id: string | null; label: string | null } {
  const now = rows.find((r) => r.state === "now");
  if (now) return { id: now.id, label: PLAN_COPY.here };
  if (stage !== "plan" && stage !== "learn") return { id: null, label: null };
  const next = rows.find((r) => r.state === "next");
  return { id: next?.id ?? null, label: stage === "plan" ? PLAN_COPY.upFirst : PLAN_COPY.upNext };
}

function Route({ a, stage }: { a: PlanArtifact; stage: PlanStage }) {
  const m = useMotionPresets();
  const move: Move = { layout: !useReducedMotion(), transition: m.transition.base };
  const focus = focusOf(a.rows, stage);
  const wrap: "done" | "now" | "todo" = stage === "closed" ? "done" : stage === "wrap" ? "now" : "todo";
  const stop = "relative grid grid-cols-[--spacing(8)_minmax(0,1fr)] gap-4 py-2";
  return (
    <motion.ol aria-label={PLAN_COPY.route} variants={m.list.container} initial="hidden" animate="shown" className="m-0 flex list-none flex-col p-0">
      {a.rows.map((r, i) => (
        <motion.li key={r.id} layout={move.layout} variants={m.list.item} transition={move.transition} className={stop}
          data-testid={`artifact-plan-${r.id}`} data-state={r.state} aria-current={r.state === "now" ? "step" : undefined}>
          <Rail travelled={passed(r)} />
          <Node state={r.state === "next" ? (focus.id === r.id ? "now" : "todo") : r.state} n={i + 1} />
          <StopCard r={r} big={focus.id === r.id} label={focus.id === r.id ? focus.label : null} ladder={a.ladder} move={move} />
        </motion.li>
      ))}
      <motion.li layout={move.layout} variants={m.list.item} transition={move.transition} className={stop} data-testid="plan-stop-wrap" data-state={wrap}>
        <Node state={wrap} n={a.rows.length + 1} end />
        <motion.div layout={move.layout} transition={move.transition} className={cn(CARD, "gap-2.5 border-dashed px-4.5 py-3.5",
          wrap === "now" ? "border-solid border-brand-forest bg-bg-panel" : "border-border bg-bg-subtle")}>
          <h4 className="m-0 text-lg font-semibold text-text">{PLAN_COPY.wrap}</h4>
          <p className="m-0 text-md text-text-dim">{wrap === "now" ? PLAN_COPY.wrapNow : PLAN_COPY.wrapLine}</p>
        </motion.div>
      </motion.li>
    </motion.ol>
  );
}

/** The plan's goal: every concept in it, ready (proficient), on today's route, or still to come. */
/** The most concepts the goal strip names under their bars. */
export const GOAL_NAMES_MAX = 8;

function GoalStrip({ ctx, rows, ladder }: { ctx: PlanContext; rows: readonly ConceptRow[]; ladder: boolean }) {
  const today = new Map(rows.map((r) => [r.id, r]));
  // A concept the course no longer has (no row today, not on the graph) is
  // left out, never shown under a stand-in name.
  const items = ctx.plan.concept_ids.flatMap((id) => {
    const row = today.get(id);
    const known = ctx.concepts.get(id);
    const name = row?.name || known?.name;
    if (!name) return [];
    const score = row ? row.score : known?.score ?? null;
    const ready = meterTier(score, ladder) === "mastered";
    return [{ id, name, state: ready ? "ready" : row ? "today" : "todo" }];
  });
  const count = (s: string) => items.filter((it) => it.state === s).length;
  const title = ctx.plan.target.title;
  const compact = items.length > GOAL_NAMES_MAX;
  return (
    <section aria-label={title} data-testid="plan-goal" className="flex flex-col gap-3 rounded-lg border border-border bg-bg-panel px-4.5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <b className="text-base font-semibold">{title}</b>
        <span className="text-md text-text-muted">{PLAN_COPY.ready(count("ready"), items.length, count("today"))}</span>
      </div>
      {/* Past GOAL_NAMES_MAX a column per name is too narrow to read in the
          artifacts pane (a plan holds up to 40): the strip keeps one bar per
          concept, its name in the title and for screen readers only. */}
      <ul data-compact={compact || undefined} className={cn("m-0 grid list-none p-0", compact ? "gap-0.5" : "gap-1")}
        style={{ gridTemplateColumns: `repeat(${Math.max(1, items.length)}, minmax(0, 1fr))` }}>
        {items.map((it) => {
          const label = `${it.name}: ${PLAN_COPY.goalState[it.state]}`;
          return (
            <li key={it.id} data-state={it.state} data-testid={`plan-goal-${it.id}`} title={compact ? label : undefined}
              className="flex min-w-0 flex-col gap-1.5 text-sm text-text-muted">
              <i aria-hidden="true" className={cn("block h-2 rounded-xs",
                it.state === "ready" ? "bg-brand-forest" : it.state !== "today" ? "bg-bg-soft"
                  // A ring on a bar a few pixels wide reads as an "o": the compact strip fills it instead.
                  : compact ? "bg-sap-300" : "bg-accent-soft ring-[length:--spacing(0.375)] ring-brand-forest ring-inset")} />
              {compact
                ? <span className="sr-only">{it.name}, {PLAN_COPY.goalState[it.state]}</span>
                : <span className="truncate" title={label}>{it.name}<span className="sr-only">, {PLAN_COPY.goalState[it.state]}</span></span>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The chip over the title: a plan-less session's goal. A plan session's pane
 *  sits beside it, and its top bar already says "Midterm 1 · session 1 of 4". */
function GoalChip({ a, ctx }: { a: PlanArtifact; ctx?: PlanContext }) {
  if (ctx || !a.goal) return null;
  return (
    <Chip data-testid="plan-chip" icon={<Icon name="art-plan" size={12} />}
      className="h-5.5 max-w-full gap-1.5 border-border-strong bg-bg-panel px-2.25 py-0 text-sm font-semibold text-text-dim">
      <span className="truncate">{a.goal}</span>
    </Chip>
  );
}

export function PlanView({ a, plan }: {
  a: PlanArtifact;
  /** The plan this session belongs to; absent for a session no plan runs. */
  plan?: PlanContext;
}) {
  const stage = stageOf(a);
  const sub = [
    PLAN_COPY.concepts(a.rows.length),
    a.checkIn ? PLAN_COPY.fromCheckIn : null,
  ].filter(Boolean).join(" · ");
  return (
    <div role="group" aria-label={PLAN_COPY.title} data-testid="artifact-plan" data-stage={stage} className="flex flex-col gap-7 pt-2 pb-4 font-sans text-text">
      <div className="flex min-w-0 flex-col items-start gap-2.5">
        <GoalChip a={a} ctx={plan} />
        <div className="flex flex-col gap-1.5">
          <h3 className="m-0 h-serif text-4xl leading-[1.1]">{PLAN_COPY.title}</h3>
          <p className="m-0 text-base text-text-dim" data-testid="plan-sub">{sub}</p>
        </div>
      </div>
      <Steps steps={stepsOf(stage, a.rows, !!a.checkIn)} />
      <Route a={a} stage={stage} />
      {plan && <GoalStrip ctx={plan} rows={a.rows} ladder={a.ladder} />}
    </div>
  );
}
