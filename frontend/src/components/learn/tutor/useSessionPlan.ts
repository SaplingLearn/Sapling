"use client";
// The plan a tutor session belongs to, as Today's plan (Tutor plans board 2,
// chat/artifacts/PlanView.tsx) shows it: its minutes and the goal strip. A plan session's tutor session is listed on its plan
// (`sessions[].session_id`), so the plan is the one that lists the open
// session. Read through `usePlans`, every course's (the same read gives the
// Tutor sidebar its Plans); a session no plan runs, or a failed read, is
// null: the view then shows the session's goal chip.
import { useEffect, useMemo, useRef } from "react";
import type { GraphNode } from "@/lib/data";
import { planConceptLevels, skillByIdOf, usePlans } from "@/lib/plans/usePlans";
import type { Plan } from "@/lib/plans/types";
import type { PlanContext } from "../chat/artifacts/PlanView";

/** The context for `sessionId` among `plans`, its concepts named and levelled off the graph. */
export function sessionPlanOf(plans: readonly Plan[] | null, sessionId: string | null, nodes: readonly GraphNode[]): PlanContext | null {
  if (!sessionId || !plans) return null;
  for (const plan of plans) {
    const session = (plan.sessions ?? []).find((s) => s.session_id === sessionId);
    if (!session) continue;
    const names = new Map(nodes.map((n) => [n.id, n.name]));
    // a concept no longer on the graph is left out, never named "Concept"
    const known = (plan.concept_ids ?? []).filter((id) => names.has(id));
    const levels = planConceptLevels(known, plan, skillByIdOf(nodes), (id) => names.get(id) ?? "");
    return { plan, session, concepts: new Map(levels.map((c) => [c.id, { name: c.name, score: c.score }])) };
  }
  return null;
}

/**
 * The student's plans, every course's (the Tutor sidebar's Plans), and the
 * open tutor session's plan among them (null for a session no plan runs, or
 * while the read failed). Read again whenever `refreshKey` changes (a session
 * opened, or one wrapped up): a plan session just started is listed on its
 * plan from then on, and a wrap-up moves the plan's progress.
 */
export function useSessionPlan(userId: string | null | undefined, sessionId: string | null, nodes: readonly GraphNode[], refreshKey = "") {
  const read = usePlans(userId, null);
  const { refresh } = read;
  const last = useRef(refreshKey);
  useEffect(() => {
    if (last.current === refreshKey) return;
    last.current = refreshKey;
    refresh();
  }, [refreshKey, refresh]);
  const plans = read.failed ? null : read.data;
  const context = useMemo(() => sessionPlanOf(plans, sessionId, nodes), [plans, sessionId, nodes]);
  /** The plan the session on screen belongs to, whole (the plan sidebar's). */
  const plan = useMemo(() => (sessionId && plans?.find((p) => (p.sessions ?? []).some((s) => s.session_id === sessionId))) || null, [plans, sessionId]);
  return { context, plan, plans, refresh };
}
