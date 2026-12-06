"use client";
/**
 * The session's learning scope: its goal, the progress against it, the
 * diagnosis the plan explains itself with, and the concepts whose practice is
 * exhausted — plus the goal editor's own busy/error state.
 *
 * Goals are session-owned. New sessions start whole-course unless the student
 * chose concepts: the goal editor, or a concept they clicked (K05: its node id,
 * never typed text matched to a concept); nothing is inherited across courses.
 *
 * `applyScope` is the one way the scope changes: every loop route that can move
 * it answers with a `LoopLearningScope`, and this applies exactly the fields it
 * sent. State only — `useLoopAnswers` owns POST /goal.
 */

import { useCallback, useRef, useState } from "react";
import type { LoopDiagnosis, LoopGoal, LoopGoalProgress, LoopLearningScope } from "@/lib/api";

export interface LoopGoalState {
  goal: LoopGoal | null;
  setGoal: (goal: LoopGoal | null) => void;
  progress: LoopGoalProgress | null;
  setProgress: React.Dispatch<React.SetStateAction<LoopGoalProgress | null>>;
  practiceUnavailable: string[];
  diagnosis: LoopDiagnosis | null;
  scopeReady: boolean;
  setScopeReady: (ready: boolean) => void;
  scopeLoading: boolean;
  setScopeLoading: (loading: boolean) => void;
  scopeError: boolean;
  setScopeError: (failed: boolean) => void;
  editorOpen: boolean;
  setEditorOpen: (open: boolean) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  error: string | null;
  setError: (message: string | null) => void;
  /** K30: the goal a start was refused on. */
  startGoal: LoopGoal | null;
  setStartGoal: (goal: LoopGoal | null) => void;
  /** The plan's "Set goal", which focus returns to. */
  buttonRef: React.RefObject<HTMLButtonElement | null>;
  applyScope: (payload: LoopLearningScope | null | undefined) => void;
  reset: () => void;
}

export function useLoopGoal(): LoopGoalState {
  const [goal, setGoal] = useState<LoopGoal | null>(null);
  const [progress, setProgress] = useState<LoopGoalProgress | null>(null);
  const [practiceUnavailable, setPracticeUnavailable] = useState<string[]>([]);
  const [diagnosis, setDiagnosis] = useState<LoopDiagnosis | null>(null);
  const [scopeReady, setScopeReady] = useState(false);
  const [scopeLoading, setScopeLoading] = useState(false);
  const [scopeError, setScopeError] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [startGoal, setStartGoal] = useState<LoopGoal | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  const applyScope = useCallback((payload: LoopLearningScope | null | undefined) => {
    if (!payload) return;
    if (payload.goal !== undefined) setGoal(payload.goal);
    if (payload.diagnosis !== undefined) setDiagnosis(payload.diagnosis);
    if (payload.goal_progress !== undefined) setProgress(payload.goal_progress);
    if (payload.goal === null) setPracticeUnavailable([]);
    else if (payload.practice_unavailable_node_ids !== undefined) setPracticeUnavailable(payload.practice_unavailable_node_ids);
  }, []);

  const reset = useCallback(() => {
    setGoal(null);
    setProgress(null);
    setPracticeUnavailable([]);
    setDiagnosis(null);
    setScopeReady(false);
    setScopeLoading(false);
    setScopeError(false);
    setEditorOpen(false);
    setBusy(false);
    setError(null);
  }, []);

  return {
    goal, setGoal, progress, setProgress, practiceUnavailable, diagnosis,
    scopeReady, setScopeReady, scopeLoading, setScopeLoading, scopeError, setScopeError,
    editorOpen, setEditorOpen, busy, setBusy, error, setError, startGoal, setStartGoal,
    buttonRef, applyScope, reset,
  };
}
