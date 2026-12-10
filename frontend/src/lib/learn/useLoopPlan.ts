"use client";
/**
 * Today's plan: the proposal GET /plan returns with its prerequisite pairs
 * (W3.1) and the goal version an approval must match, and the approved plan as
 * GET /status reports it — the session panel's list after a reload, with the
 * cursor the server moves (K08).
 *
 * State only — `useLoopSync` owns GET /plan and `useLoopAnswers` owns
 * POST /plan/approve.
 */

import { useCallback, useState } from "react";
import type { LoopPlanConcept, LoopPlanStarting } from "@/lib/api";
import type { ApprovedPlan } from "@/components/learn/tutor/sessionView";

export interface LoopPlanState {
  plan: LoopPlanConcept[] | null;
  setPlan: (plan: LoopPlanConcept[] | null) => void;
  /** W3.1: GET /plan prereq pairs — kept through approve for the session panel. */
  prereqs: LoopPlanStarting[];
  setPrereqs: (pairs: LoopPlanStarting[]) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  loading: boolean;
  setLoading: (loading: boolean) => void;
  goalVersion: number | undefined;
  setGoalVersion: (version: number | undefined) => void;
  approved: ApprovedPlan | null;
  setApproved: (plan: ApprovedPlan | null) => void;
  /** Drop the proposal on screen; approval stays explicit. */
  clearProposal: () => void;
  reset: () => void;
}

export function useLoopPlan(): LoopPlanState {
  const [plan, setPlan] = useState<LoopPlanConcept[] | null>(null);
  const [prereqs, setPrereqs] = useState<LoopPlanStarting[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [goalVersion, setGoalVersion] = useState<number | undefined>(undefined);
  const [approved, setApproved] = useState<ApprovedPlan | null>(null);

  const clearProposal = useCallback(() => {
    setPlan(null);
    setGoalVersion(undefined);
  }, []);

  const reset = useCallback(() => {
    setPlan(null);
    setApproved(null);
    setGoalVersion(undefined);
    setBusy(false);
    setLoading(false);
  }, []);

  return {
    plan, setPlan, prereqs, setPrereqs, busy, setBusy, loading, setLoading,
    goalVersion, setGoalVersion, approved, setApproved, clearProposal, reset,
  };
}
