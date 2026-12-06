"use client";
// The plan, as a turn in the conversation (design: Chat.dc.html "Plan
// proposed"; wf-session note 4). The tutor places the student in one line
// from the check-in ("Big-O looks solid, recursion is the gap, and linked
// lists are new."), says the plan is open on the right, and the plan itself
// is the artifact card under it (the pane shows its concepts). Then the
// action row: Start this plan · Change the plan (Set goal with no goal yet).
import React, { useLayoutEffect, useRef } from "react";
import type { LoopDiagnosis, LoopPlanConcept, LoopPlanStarting } from "@/lib/api";
import { LEARNING_COPY } from "@/lib/learningCopy";
import { levelFor, type SkillLevel } from "@/lib/levels";
import { ChatIndent } from "../../chat/ChatPanel";
import { mayTakeFocus } from "../modalOpen";
import { TutorTurn } from "../TutorTurn";

export const PLAN_V2_COPY = {
  placed: "Thanks, that's enough to place you.",
  today: "Here's what I'd do today. It's open on the right, and you can change it.",
  changeGoal: "Change the plan",
  setGoal: "Set goal",
  building: "Building your plan…",
  failed: "Today's plan didn't load.",
  empty: "Nothing to plan right now. Ask the tutor anything.",
} as const;

/** "A", "A and B", "A, B and C". */
export function nameList(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export type StartRow = { id: string; name: string; level: SkillLevel; p: number | null };

/** Every concept the check-in covered, in today's plan order (the rest after,
 *  as the diagnosis lists them). A concept it measured reads the planner's
 *  belief on the ladder; one it never reached is Not started, never the prior. */
export function startingRows(
  diagnosis: LoopDiagnosis | null,
  starting: readonly LoopPlanStarting[],
  plan: readonly LoopPlanConcept[] | null,
  names: Map<string, string>,
): StartRow[] {
  if (!diagnosis) return [];
  const p = new Map(starting.map((s) => [s.node_id, s.p_known]));
  const at = new Map((plan ?? []).map((c, i) => [c.node_id, i]));
  const label = new Map((plan ?? []).map((c) => [c.node_id, c.concept_name]));
  // a skill with no name (not in the plan, not on the graph) is left out
  const rows = diagnosis.skills.flatMap((s, i) => {
    const name = label.get(s.node_id) || names.get(s.node_id);
    if (!name) return [];
    const belief = s.observations > 0 ? p.get(s.node_id) ?? null : null;
    return [{ row: { id: s.node_id, name, level: levelFor(belief), p: belief }, order: at.get(s.node_id) ?? (at.size + i) }];
  });
  return rows.sort((a, b) => a.order - b.order).map((r) => r.row);
}

/** The tutor's placing line, in the design's words: what looks solid
 *  (Developing or Proficient), what is the gap (measured, Getting started),
 *  what is new (never answered). No check-in: nothing to place. A measured
 *  concept is never called new. */
export function planIntro(rows: readonly StartRow[]): string | null {
  if (rows.length === 0) return null;
  const named = (...levels: string[]) => rows.filter((r) => levels.includes(r.level)).map((r) => r.name);
  const clause = (names: string[], one: string, many: string) => names.length ? `${nameList(names)} ${names.length === 1 ? one : many}` : null;
  const parts = [
    clause(named("develop", "profic"), "looks solid", "look solid"),
    clause(named("novice"), "is the gap", "are the gaps"),
    clause(named("not_started"), "is new", "are new"),
  ].filter((p): p is string => p !== null);
  const said = nameList(parts);
  return `${PLAN_V2_COPY.placed} ${said.charAt(0).toUpperCase()}${said.slice(1)}.`;
}

/** Whether the goal editor's opener is locked: any request in flight, the
 *  scope not loaded, or a grade waiting to be saved. */
export function goalLocked(reasons: readonly boolean[]): boolean {
  return reasons.some(Boolean);
}

export function PlanV2({
  plan, starting, busy, loadFailed, onApprove, onRetry, diagnosis, names, goal, goalRef, artifact,
}: {
  diagnosis: LoopDiagnosis | null;
  names: Map<string, string>;
  plan: LoopPlanConcept[] | null;
  /** GET /plan `starting`: the planner's belief per concept the check-in measured. */
  starting: LoopPlanStarting[];
  busy: boolean;
  loadFailed: boolean;
  onApprove: () => void;
  onRetry: () => void;
  /** Set goal: the goal editor the header's Edit goal opens. */
  goal: { has: boolean; disabled: boolean; open: () => void };
  /** Set goal's button, which takes focus back when the editor is cancelled. */
  goalRef: React.Ref<HTMLButtonElement>;
  /** The plan's artifact card (the pane opens it). */
  artifact?: React.ReactNode;
}) {
  // spec §13 A135: the plan replaces the check-in, so its first line takes
  // focus, unless the student already moved it beside the conversation.
  const leadRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const lead = leadRef.current;
    if (lead && mayTakeFocus(lead)) lead.focus();
  }, []);
  // Nothing about the start is said until the plan (and its `starting`) has
  // landed: a row read before it would call a measured concept new.
  const rows = plan === null ? [] : startingRows(diagnosis, starting, plan, names);
  const placed = plan !== null && plan.length > 0 ? planIntro(rows) : null;
  const ready = plan !== null && plan.length > 0;
  return (
    <div className="flex flex-col gap-4" data-testid="loop-plan-v2">
        {/* Focused on arrival; polite, so the turn that replaces "Building your plan…" is read out. */}
        <div ref={leadRef} tabIndex={-1} aria-live="polite" className="outline-none" data-testid="loop-plan-intro">
          <TutorTurn>
            {plan === null ? (loadFailed ? PLAN_V2_COPY.failed : PLAN_V2_COPY.building)
              : plan.length === 0 ? PLAN_V2_COPY.empty
                : placed ? `${placed}\n\n${PLAN_V2_COPY.today}` : PLAN_V2_COPY.today}
          </TutorTurn>
        </div>
        {ready && artifact && <ChatIndent>{artifact}</ChatIndent>}
        <ChatIndent>
          <div className="flex flex-wrap items-center gap-1.5">
            {plan === null && loadFailed && (
              <button data-testid="loop-plan-retry" className="btn btn--sm" onClick={onRetry}>Try again</button>
            )}
            {ready && (
              <button data-testid="loop-plan-approve" className="btn btn--sm btn--primary" disabled={busy} onClick={onApprove}>
                {busy ? "Saving…" : LEARNING_COPY.startPlan}
              </button>
            )}
            {plan !== null && (
              <button ref={goalRef} type="button" data-testid="loop-set-goal" className="btn btn--sm"
                disabled={goal.disabled} onClick={goal.open}>
                {goal.has ? PLAN_V2_COPY.changeGoal : PLAN_V2_COPY.setGoal}
              </button>
            )}
          </div>
        </ChatIndent>
    </div>
  );
}
