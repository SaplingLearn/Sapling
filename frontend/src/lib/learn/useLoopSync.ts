"use client";
/**
 * What the loop screen READS about the session it is on, and where an error
 * goes.
 *
 * The phase is server-driven (spec §9: the ZPD gates are server-side), so these
 * are the reads the screen can make — GET /status, GET /plan, POST /probe/next
 * and the recovery re-read after a submission that did not settle — plus the
 * one error router every handler calls, and the reset that lets go of a
 * session's view. Nothing here decides anything about the loop: it applies what
 * the server said.
 */

import { useCallback, useEffect, useRef } from "react";
import {
  closeLoopSession, getLoopPlan, getLoopSessionStatus, loopPauseOf, nextLoopProbe,
  type LoopSessionStatus,
} from "@/lib/api";
import { extractErrorDetail, humanizeError } from "@/lib/errorMessage";
import type { useToast } from "@/components/ToastProvider";
import { sessionRefusal } from "@/components/learn/sessionErrors";
import { CLOSED_ELSEWHERE_COPY, MAX_TIMER_MS } from "./copy";
import { statusPhase } from "./messages";
import type { LoopUiState } from "./machine";
import type { LoopCore } from "./useLoopCore";
import type { LoopPicker } from "./useLoopPicker";
import type { LoopDegraded } from "./useLoopDegraded";
import type { LoopSessionState } from "./useLoopSession";
import type { LoopGoalState } from "./useLoopGoal";
import type { LoopProbeState } from "./useLoopProbe";
import type { LoopExamDone } from "@/lib/loopExam";
import type { LoopPlanState } from "./useLoopPlan";
import type { LoopAttemptState } from "./useLoopAttempt";
import type { LoopPromptState } from "./useLoopPrompts";
import type { LoopChatState } from "./useLoopChat";
import type { LoopCloseState } from "./useLoopClose";

/** How an error reaches the student: a budget 429 is the banner, a closed
 *  session is the close, anything else a toast — unless the screen already says
 *  it inline (`shownInline`: a load error with its own Try again), because one
 *  event gets one message, never a toast and an inline line both. */
export type ReportError = (err: unknown, fallback: string, opts?: { shownInline?: boolean }) => void;

export interface LoopSyncInput {
  core: LoopCore;
  state: LoopUiState;
  toast: ReturnType<typeof useToast>;
  picker: LoopPicker;
  degraded: LoopDegraded;
  session: LoopSessionState;
  goal: LoopGoalState;
  probe: LoopProbeState;
  plan: LoopPlanState;
  attempt: LoopAttemptState;
  prompts: LoopPromptState;
  chat: LoopChatState;
  close: LoopCloseState;
  /** tutor/useSessionShell.ts: what a status says about the session — its kind,
   *  and a chat's concept — and, for a chat, its "Check me" concepts' read. */
  noteShellStatus: (sid: string, st: LoopSessionStatus) => void;
  /** The answered cards kept in the log, cleared when the session changes. */
  answered: { clearChecks: () => void; clearProbes: () => void };
}

export interface LoopSync {
  reportError: ReportError;
  /** The session is closed (a 409 from any teaching route, or /status). */
  enterClosed: (sid: string) => Promise<void>;
  applyStatus: (sid: string, st: LoopSessionStatus) => void;
  reconcile: (sid: string, g: number, epoch?: number) => Promise<void>;
  clearSessionView: () => void;
  loadLearningScope: (sid: string, g: number) => Promise<LoopSessionStatus | null>;
  loadPlan: (sid: string, g: number) => Promise<void>;
  nextProbe: (sid: string, g: number) => Promise<void>;
  examDone: (sid: string, r: LoopExamDone) => void;
  retryLearningScope: () => Promise<void>;
  /** K26: re-enter the session on screen as the server now has it. The session
   *  flow puts its `resume` here, because that is what re-entering is; this
   *  hook only needs to be able to call it. One at a time. */
  resyncRef: React.RefObject<(sid: string) => void>;
}

export function useLoopSync(input: LoopSyncInput): LoopSync {
  const {
    core, state, toast, picker, degraded, session, goal, probe, plan, attempt, prompts, chat, close,
    noteShellStatus, answered,
  } = input;
  const { userId, gen, sessionRef, turnEpoch, streamAbortRef, dispatch } = core;
  // Destructured so the dependency lists name the stable setters, not the parts
  // (each part is a fresh object every render).
  const { dropFromPicker } = picker;
  const { setStarting, setLoadError, reset: resetSession } = session;
  const { applyScope, setScopeLoading, setScopeReady, setScopeError, setBusy: setGoalBusy, reset: resetGoal } = goal;
  const { setItem: setProbeItem, setBusy: setProbeBusy, setExam, setExamResults, pose: poseProbe, reset: resetProbe } = probe;
  const { setPlan, setPrereqs, setGoalVersion, setBusy: setPlanBusy, setLoading: setPlanLoading, setApproved, reset: resetPlan } = plan;
  const { invalidateHint, setFeedbackPending, setPendingGrade, reset: resetAttempt } = attempt;
  const { setPrequestion, setSelfExplain, reset: resetPrompts } = prompts;
  const { reset: resetChat } = chat;
  const { setBusy: setCloseBusy, setNote: setCloseNote, show: showClose, reset: resetClose } = close;
  const { reset: resetDegraded, setNoCheckItems } = degraded;
  const { clearChecks, clearProbes } = answered;
  const resyncRef = useRef<(sid: string) => void>(() => {});

  // A daily (or per-minute) pause lifts at its reset time — never earlier, and
  // a session cap never (a new session starts fresh, A39). Owner question in
  // HANDOFF-13: whether a pause with no reset time should re-check on a timer.
  const paused = state.budgetPause;
  useEffect(() => {
    if (!paused || paused.sessionCapped || !paused.resetAt) return;
    const ms = Date.parse(paused.resetAt) - Date.now();
    if (Number.isNaN(ms) || ms > MAX_TIMER_MS) return;
    const t = setTimeout(() => dispatch({ type: "budget_clear" }), Math.max(0, ms));
    return () => clearTimeout(t);
  }, [paused, dispatch]);

  /** Show the session's stored close — POST /close is idempotent (A60) — and
   *  drop it from the picker. */
  const enterClosed = useCallback(async (sid: string) => {
    // A terminal close invalidates pre-close status/plan/hint requests too,
    // not only the active stream. Their snapshots must never reopen it.
    const g = ++gen.current;
    invalidateHint();
    streamAbortRef.current?.abort();
    setStarting(false);
    setScopeLoading(false);
    setProbeBusy(false);
    setPlanLoading(false);
    setPlanBusy(false);
    setGoalBusy(false);
    setCloseBusy(false);
    setFeedbackPending(false);
    setPendingGrade(null);
    setPrequestion(null);
    setSelfExplain(null);
    dispatch({ type: "check", item: null });
    dispatch({ type: "phase", phase: "close" });
    dropFromPicker(sid);
    try {
      const r = await closeLoopSession(sid, userId);
      if (g === gen.current) showClose(sid, r);
    } catch {
      if (g === gen.current) setCloseNote(CLOSED_ELSEWHERE_COPY);
    }
  }, [
    userId, gen, streamAbortRef, dispatch, dropFromPicker, invalidateHint, showClose, setStarting,
    setScopeLoading, setProbeBusy, setPlanLoading, setPlanBusy, setGoalBusy, setCloseBusy,
    setFeedbackPending, setPendingGrade, setPrequestion, setSelfExplain, setCloseNote,
  ]);

  const reportError = useCallback<ReportError>((err, fallback, opts) => {
    const pause = loopPauseOf(err); // K11: the loop's tutor budget, or the daily AI limit
    if (pause) {
      dispatch({ type: "budget", level: "hard", resetAt: pause.resetAt, sessionCapped: pause.sessionCapped, pauseNovice: pause.pauseNovice, aiLimit: pause.aiLimit });
      return;
    }
    const { status, detail } = extractErrorDetail(err);
    const sid = sessionRef.current;
    const refusal = sessionRefusal(status, detail); // K26: closed (or gone), or moved
    if (refusal === "closed" && sid) {
      void enterClosed(sid);
      return;
    }
    if (refusal === "moved" && sid) {
      resyncRef.current(sid); // one in flight already re-reads it
      return;
    }
    if (opts?.shownInline) return;
    toast.error(humanizeError(err, fallback));
  }, [toast, enterClosed, dispatch, sessionRef]);

  /** Apply GET /status: the phase, and the open item's pose or none. */
  const applyStatus = useCallback((sid: string, st: LoopSessionStatus) => {
    invalidateHint();
    applyScope(st); noteShellStatus(sid, st); // its kind; a chat's concept and Check me read
    if (st.approved_plan) setApproved(st.approved_plan);
    if (st.practiced_node_ids) dispatch({ type: "practiced", nodeIds: st.practiced_node_ids }); // W3.2
    setPendingGrade(st.pending_grade ?? null);
    if (st.loop_phase === "close") {
      void enterClosed(sid);
      return;
    }
    dispatch({ type: "check", item: st.check ?? null });
    dispatch({ type: "phase", phase: statusPhase(st) });
    setFeedbackPending(statusPhase(st) === "feedback");
    // spec §13 A138/A139: an open guess or "why" prompt is restored read-only
    // (its pose row is already in the transcript)
    setPrequestion(st.prequestion ?? null);
    setSelfExplain(st.self_explain ?? null);
  }, [
    enterClosed, applyScope, invalidateHint, dispatch, noteShellStatus, setApproved,
    setPendingGrade, setFeedbackPending, setPrequestion, setSelfExplain,
  ]);

  /** After a submission that did not settle (a 409, a stream error, Stop): the
   *  server may already have graded it, so re-read where the session stands.
   *  Read-only. If even that fails, the item is cleared (fail closed): "Check
   *  me" re-poses it while it is still open (/check/next is idempotent then). */
  const reconcile = useCallback(async (sid: string, g: number, epoch = turnEpoch.current) => {
    const current = () => g === gen.current && epoch === turnEpoch.current && sid === sessionRef.current;
    try {
      const st = await getLoopSessionStatus(sid, userId);
      if (current()) applyStatus(sid, st);
    } catch {
      if (current()) dispatch({ type: "check", item: null });
    }
  }, [userId, applyStatus, dispatch, gen, sessionRef, turnEpoch]);

  /** Let go of everything this session's view holds. */
  const clearSessionView = useCallback(() => {
    ++turnEpoch.current;
    invalidateHint();
    streamAbortRef.current?.abort();
    streamAbortRef.current = null;
    dispatch({ type: "reset" });
    clearChecks();
    clearProbes();
    resetSession();
    resetGoal();
    resetProbe();
    resetDegraded();
    resetPlan();
    resetChat();
    resetAttempt();
    resetPrompts();
    resetClose();
  }, [
    turnEpoch, streamAbortRef, dispatch, invalidateHint, clearChecks, clearProbes, resetSession,
    resetGoal, resetProbe, resetDegraded, resetPlan, resetChat, resetAttempt, resetPrompts, resetClose,
  ]);

  const loadPlan = useCallback(async (sid: string, g: number) => {
    if (g !== gen.current) return;
    setPlanLoading(true);
    setLoadError(null);
    setPlan(null);
    setPrereqs([]);
    setGoalVersion(undefined);
    try {
      const r = await getLoopPlan(sid, userId);
      if (g !== gen.current) return;
      applyScope(r);
      setScopeReady(true);
      setScopeError(false);
      setGoalVersion(r.goal_version);
      setPlan(r.concepts ?? []);
      setPrereqs(r.starting ?? []);
      if (r.phase) dispatch({ type: "phase", phase: r.phase }); // an empty plan teaches at once
    } catch (err) {
      if (g !== gen.current) return;
      setLoadError("plan");
      reportError(err, "Couldn't load today's plan.", { shownInline: true });
    } finally {
      if (g === gen.current) setPlanLoading(false);
    }
  }, [
    userId, gen, reportError, applyScope, dispatch, setPlanLoading, setLoadError,
    setPlan, setPrereqs, setGoalVersion, setScopeReady, setScopeError,
  ]);

  const nextProbe = useCallback(async (sid: string, g: number) => {
    if (g !== gen.current) return;
    setProbeBusy(true);
    setLoadError(null);
    try {
      const r = await nextLoopProbe(sid, userId);
      if (g !== gen.current) return;
      applyScope(r);
      if (r.done) {
        setPendingGrade(null);
        setProbeItem(null);
        if (r.no_check_items) setNoCheckItems(r.preparing ? "preparing" : "none");
        dispatch({ type: "phase", phase: r.phase });
        if (r.phase === "plan") await loadPlan(sid, g);
      } else if ("exam" in r) {
        // a plan's last session: its practice exam stands in for the check-in
        setPendingGrade(null);
        setProbeItem(null);
        setExam({ sid, ...r.exam });
      } else if ("pending_grade" in r) {
        setPendingGrade(r.pending_grade);
        setProbeItem(null);
      } else {
        setPendingGrade(null);
        poseProbe(r);
      }
    } catch (err) {
      if (g !== gen.current) return;
      setLoadError("probe");
      reportError(err, "Couldn't load the next question.", { shownInline: true });
    } finally {
      if (g === gen.current) setProbeBusy(false);
    }
  }, [
    userId, gen, loadPlan, reportError, applyScope, dispatch, setProbeBusy, setLoadError,
    setPendingGrade, setProbeItem, setNoCheckItems, setExam, poseProbe,
  ]);

  /** The practice exam is over on the server (`finishLoopExam`): what it moved,
   *  its results (they stay in the transcript), and on to the session's plan. */
  const examDone = useCallback((sid: string, r: LoopExamDone) => {
    applyScope(r);
    setExamResults({ sid, results: r.practice_exam_results });
    dispatch({ type: "phase", phase: r.phase });
    void loadPlan(sid, gen.current);
  }, [applyScope, setExamResults, dispatch, loadPlan, gen]);

  const loadLearningScope = useCallback(async (sid: string, g: number) => {
    if (g !== gen.current) return null;
    setScopeLoading(true);
    try {
      const response = await getLoopSessionStatus(sid, userId);
      if (g !== gen.current) return null;
      applyStatus(sid, response);
      setScopeReady(true);
      setScopeError(false);
      return response;
    } catch {
      if (g === gen.current) setScopeError(true);
      return null;
    } finally {
      if (g === gen.current) setScopeLoading(false);
    }
  }, [userId, gen, applyStatus, setScopeLoading, setScopeReady, setScopeError]);

  const retryLearningScope = async () => {
    const sid = session.sessionId;
    if (!sid) return;
    const g = gen.current;
    const latest = await loadLearningScope(sid, g);
    if (!latest || g !== gen.current) return;
    const phase = statusPhase(latest);
    if (phase === "probe") await nextProbe(sid, g);
    else if (phase === "plan") await loadPlan(sid, g);
  };

  return {
    reportError, enterClosed, applyStatus, reconcile, clearSessionView,
    loadLearningScope, loadPlan, nextProbe, examDone, retryLearningScope, resyncRef,
  };
}
