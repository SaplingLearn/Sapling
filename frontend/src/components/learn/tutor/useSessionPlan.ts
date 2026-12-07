"use client";
// The plan a tutor session belongs to, as Today's plan (Tutor plans board 2,
// chat/artifacts/PlanView.tsx) shows it: its minutes and the goal strip. A plan session's tutor session is listed on its plan
// (`sessions[].session_id`), so the plan is the one that lists the open
// session. Read through `usePlans`, every course's (the same read gives the
// Tutor sidebar its Plans); a session no plan runs, or a failed read, is
// null: the view then shows the session's goal chip.
import { useEffect, useMemo, useState } from "react";
import type { GraphNode } from "@/lib/data";
import { planConceptLevels, skillByIdOf, usePlans } from "@/lib/plans/usePlans";
import type { Plan } from "@/lib/plans/types";
import type { PlanContext } from "../chat/artifacts/PlanView";
import type { SessionKind } from "./sessions";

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

/** Whether a plan lists `sessionId` among its sessions. */
const listsSession = (plans: readonly Plan[] | null, sessionId: string) =>
  !!plans?.some((p) => (p.sessions ?? []).some((s) => s.session_id === sessionId));

/** What tells the plans to read again: the live session (its listed kind,
 *  when a list has said) and whether it is wrapped up. */
export type PlanRefresh = { live: string | null; kind?: SessionKind | null; closed: boolean };

/**
 * The student's plans, every course's (the Tutor sidebar's Plans), and the
 * open tutor session's plan among them (null for a session no plan runs, or
 * while the read failed). Read again only when a plan has changed: a live
 * session that may be a plan's (a plan session, or one no list has named) and
 * that no plan lists yet — a plan session just started, listed on its plan
 * from then on — and a wrap-up, which moves the plan's progress. A switch to a
 * chat, to a session its plan already lists, or letting go of one changes no
 * plan, so it reads nothing (owner, 2026-12-07: a switch was slow).
 */
export function useSessionPlan(userId: string | null | undefined, sessionId: string | null, nodes: readonly GraphNode[], { live, kind, closed }: PlanRefresh) {
  const read = usePlans(userId, null);
  const { refresh } = read;
  const plans = read.failed ? null : read.data;
  const missing = !read.loading && live && (!kind || kind === "plan") && !listsSession(plans, live) ? live : null;
  // Each session missed is asked about once, each wrap-up once (`n` counts the asks).
  const [asked, setAsked] = useState({ missing: null as string | null, closed, n: 0 });
  const ask = (missing !== null && missing !== asked.missing) || (closed && !asked.closed);
  if (ask || closed !== asked.closed) setAsked({ missing: missing ?? asked.missing, closed, n: asked.n + (ask ? 1 : 0) });
  useEffect(() => {
    if (asked.n > 0) refresh();
  }, [asked.n, refresh]);
  const context = useMemo(() => sessionPlanOf(plans, sessionId, nodes), [plans, sessionId, nodes]);
  /** The plan the session on screen belongs to, whole (the plan sidebar's). */
  const plan = useMemo(() => (sessionId && plans?.find((p) => (p.sessions ?? []).some((s) => s.session_id === sessionId))) || null, [plans, sessionId]);
  return { context, plan, plans, refresh };
}
