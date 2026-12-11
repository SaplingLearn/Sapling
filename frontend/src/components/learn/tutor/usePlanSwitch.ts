"use client";
// Moving between a plan's sessions from its sidebar (owner, 2026-12-06: "a bug
// when clicking between sessions"). A click lets go of the session on screen
// at once (a finished one's transcript loads, today's or a later one starts or
// resumes), and until the asked-for session is on screen the screen holds
// nothing: the sidebar must not fall back to the Tutor sidebar meanwhile (it
// used to, for as long as the load took), and the conversation must not offer
// an empty chat. `switching` is what the plan sidebar holds then: the plan,
// the asked-for session raised.
//
// A start answers after a round trip: it shows its session only while it is
// still the student's last move, so a second click, a Back to the course or
// anything else shown meanwhile wins over it. A start that fails goes back to
// the session the click left.
import { useLayoutEffect, useRef, useState } from "react";
import type { Plan, PlanSession } from "@/lib/plans/types";
import type { TutorSessionRow } from "./sessions";

/** The switch under way: the plan, and the session it asked for (`live`: one
 *  that is going on, not a finished one's transcript). */
export type PlanSwitch = { plan: Plan; index: number; live: boolean };

const START_FAILED = "Couldn't start the plan's session.";

export function usePlanSwitch({ shown, inSession, failed, openRow, letGo, startSession, reportError }: {
  /** The session on screen (live or read-only); null while none is. */
  shown: string | null;
  /** The Tutor is on its session view. */
  inSession: boolean;
  /** The screen's load failed (its error card stands instead). */
  failed: boolean;
  /** Show a listed session: an open one resumes, a finished one opens read-only. */
  openRow: (row: TutorSessionRow) => void;
  /** Let go of the session on screen. */
  letGo: () => void;
  /** Start (or resume) a plan's session and show it while `still()`; rejects when refused. */
  startSession: (planId: string, index: number, still: () => boolean) => Promise<void>;
  reportError: (err: unknown, fallback: string) => void;
}) {
  // `from`: the session on screen at the click (it is let go of at once).
  const [target, setTarget] = useState<(PlanSwitch & { token: number; from: string | null }) | null>(null);
  // Over once another session is on screen (the asked-for one, or whatever the
  // student went to instead), the view has moved on, or the load failed.
  const over = target !== null && (!inSession || failed || (shown !== null && shown !== target.from));
  if (over) setTarget(null);
  const active = over ? null : target;
  // The token of the switch under way (0: none): a start's answer is shown only while it is still its own.
  const current = useRef(0);
  const tokens = useRef(0);
  useLayoutEffect(() => { current.current = active?.token ?? 0; });

  const begin = (plan: Plan, index: number, live: boolean, from: string | null = shown) => {
    const token = ++tokens.current;
    setTarget({ plan, index, live, token, from });
    return token;
  };
  const rowOf = (plan: Plan, s: PlanSession): TutorSessionRow | null =>
    s.session_id ? { id: s.session_id, topic: "", courseId: plan.course_id, startedAt: "", open: s.state !== "done", kind: "plan" } : null;

  /** A finished session's row: its conversation, read-only. */
  const openDone = (plan: Plan, s: PlanSession) => {
    const row = rowOf(plan, s);
    if (!row) return;
    begin(plan, s.index, false);
    openRow(row);
  };
  /** Start (or go back to) session `index`: today's, a later one's Start now,
   *  a transcript's "Back to session n". Once is enough while it is on its way. */
  const start = (plan: Plan, index: number) => {
    if (active?.plan.id === plan.id && active.index === index && active.live) return;
    const left = plan.sessions.find((s) => s.session_id !== null && s.session_id === shown);
    const token = begin(plan, index, true);
    letGo();
    startSession(plan.id, index, () => current.current === token).catch((err: unknown) => {
      if (current.current !== token) return;
      reportError(err, START_FAILED);
      const row = left && rowOf(plan, left);
      if (!row || !left) return setTarget(null);
      begin(plan, left.index, row.open, null);
      openRow(row);
    });
  };
  /** What the sidebar holds: the switch, while nothing is on screen. */
  const switching: PlanSwitch | null = active && shown === null ? { plan: active.plan, index: active.index, live: active.live } : null;
  return { switching, openDone, start };
}
