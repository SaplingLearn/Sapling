"use client";
/**
 * The three things the student commits before teaching starts: a check-in
 * answer, the session's goal and the plan.
 *
 * None of them decides the phase — every one of these routes answers with the
 * phase the loop is now in, and that is what the screen follows.
 */

import {
  answerLoopProbe, approveLoopPlan, getLoopSessionStatus, setLoopGoal,
  type LoopCheckAnswer, type LoopGoal, type LoopProbeAnswerResult,
} from "@/lib/api";
import { extractErrorDetail, humanizeError } from "@/lib/errorMessage";
import type { useToast } from "@/components/ToastProvider";
import { LOOP_GOAL_MAX_TARGETS, LOOP_GOAL_TEXT_MAX } from "@/components/learn/loopShared";
import { answerLine, type AnsweredProbe } from "@/components/learn/tutor/answered";
import type { GraphNode } from "@/lib/data";
import { PROBE_REFUSED_COPY, PROBE_UNAVAILABLE_COPY } from "./copy";
import { EMPTY_DRAFT, asMsg, draftAnswer, statusPhase } from "./messages";
import type { LoopUiState } from "./machine";
import type { LoopCore } from "./useLoopCore";
import type { LoopPicker } from "./useLoopPicker";
import type { LoopGraphState } from "./useLoopGraph";
import type { LoopDegraded } from "./useLoopDegraded";
import type { LoopSessionState } from "./useLoopSession";
import type { LoopGoalState } from "./useLoopGoal";
import type { LoopProbeState } from "./useLoopProbe";
import type { LoopPlanState } from "./useLoopPlan";
import type { LoopAttemptState } from "./useLoopAttempt";
import type { LoopPromptState } from "./useLoopPrompts";
import type { LoopChatState } from "./useLoopChat";
import type { LoopSync } from "./useLoopSync";

export interface LoopAnswersInput {
  core: LoopCore;
  state: LoopUiState;
  toast: ReturnType<typeof useToast>;
  interceptCrisis: (payload: unknown) => boolean;
  sync: LoopSync;
  picker: LoopPicker;
  graph: LoopGraphState;
  degraded: LoopDegraded;
  session: LoopSessionState;
  goal: LoopGoalState;
  probe: LoopProbeState;
  plan: LoopPlanState;
  attempt: LoopAttemptState;
  prompts: LoopPromptState;
  chat: LoopChatState;
  /** The check-in questions kept in the log as the record. */
  answeredProbes: { add: (p: Omit<AnsweredProbe, "key">) => void };
  /** A chat turn: the plan's approval sends the first teaching message. */
  send: (text: string) => void;
}

export interface LoopAnswers {
  /** A check-in answer: the card's pick, or (`typed`) a written one from the composer. */
  submitProbe: (idk: boolean, typed?: string) => Promise<void>;
  /** Shared with the saved-grade recovery, which finishes the same answer. */
  applyProbeAnswer: (r: LoopProbeAnswerResult, g: number) => Promise<void>;
  saveGoal: (requested: LoopGoal | null) => Promise<void>;
  approvePlan: () => Promise<void>;
}

export function useLoopAnswers(input: LoopAnswersInput): LoopAnswers {
  const {
    core, state, toast, interceptCrisis, sync, picker, graph, degraded,
    session, goal, probe, plan, attempt, prompts, chat, answeredProbes, send,
  } = input;
  const { userId, gen, turnEpoch, focusAfterRef, dispatch } = core;
  const { loadPlan, nextProbe, reportError, reconcile, applyStatus, retryLearningScope } = sync;
  const { sessionId } = session;
  const { courseId } = picker;

  /** After a graded answer: the probe's last answer already moved the session
   *  to `plan` (a /probe/next now would 409), otherwise the next item. */
  const advanceProbe = async (done: boolean, g: number) => {
    if (!sessionId || attempt.hypercorrectionHold) return;
    attempt.setDwellMs(null);
    if (done) {
      probe.setItem(null);
      dispatch({ type: "phase", phase: "plan" });
      await loadPlan(sessionId, g);
    } else {
      await nextProbe(sessionId, g);
    }
  };

  const applyProbeAnswer = async (r: LoopProbeAnswerResult, g: number) => {
    goal.applyScope(r);
    if (r.graded) {
      attempt.setPendingGrade(null);
      void graph.refresh();
      probe.setCount((n) => n + 1);
      // no right or wrong during the check-in (Chat.dc.html): on to the next
      await advanceProbe(r.probe_done, g);
      return;
    }
    if (r.refused) {
      probe.setNote(PROBE_REFUSED_COPY);
      return;
    }
    probe.setNote(PROBE_UNAVAILABLE_COPY);
    if (sessionId) await nextProbe(sessionId, g);
  };

  const submitProbe = async (idk: boolean, typed?: string) => {
    if (!sessionId || !probe.item || probe.busy || attempt.pendingGrade) return;
    focusAfterRef.current = "probe-answer"; // a new item, the answer or the plan takes focus first
    ++turnEpoch.current;
    const g = gen.current;
    // an idk states no confidence (spec §13 A127)
    const draft = typed === undefined ? probe.draft : { ...probe.draft, answer: typed };
    const item = probe.item;
    const a: LoopCheckAnswer = idk ? { idk: true } : draftAnswer(draft, item.format);
    // once answered, the card stays in the log after the row it followed, then the answer's bubble
    const asked = { anchor: chat.messages[chat.messages.length - 1]?.id ?? null, item, draft, number: probe.count + 1 };
    probe.setBusy(true);
    probe.setNote(null);
    try {
      const r = await answerLoopProbe(sessionId, userId, item.question_hash, a);
      if (g !== gen.current) return;
      if (interceptCrisis(r)) { probe.setDraft(EMPTY_DRAFT); return; } // still posed, ungraded
      if (r.graded) {
        answeredProbes.add(asked);
        chat.push(asMsg("user", answerLine(asked.item, draft, idk)));
      }
      await applyProbeAnswer(r, g);
    } catch (err) {
      if (g === gen.current) {
        reportError(err, "Couldn't send that answer.");
        void reconcile(sessionId, g);
      }
    } finally {
      if (g === gen.current) probe.setBusy(false);
    }
  };

  const saveGoal = async (requested: LoopGoal | null) => {
    if (!sessionId || !courseId || goal.busy || !goal.scopeReady || attempt.pendingGrade) return;
    if (state.phase !== "probe" && state.phase !== "plan") return;
    const ownIds = ownConceptIds(graph.graph.nodes, courseId);
    if (requested && (requested.text.length > LOOP_GOAL_TEXT_MAX || requested.target_node_ids.length < 1 || requested.target_node_ids.length > LOOP_GOAL_MAX_TARGETS ||
      requested.target_node_ids.some((id) => !ownIds.has(id)))) {
      goal.setError(`Confirm 1–${LOOP_GOAL_MAX_TARGETS} concepts from this course.`);
      return;
    }
    const sid = sessionId;
    const g = ++gen.current;
    goal.setBusy(true);
    goal.setError(null);
    try {
      const response = await setLoopGoal(sid, userId, requested);
      if (g !== gen.current) return;
      if (interceptCrisis(response)) return; // the goal was not stored
      goal.applyScope(response);
      goal.setProgress(response.goal_progress ?? null);
      goal.setScopeReady(true);
      goal.setEditorOpen(false);
      probe.setItem(null);
      probe.setDraft(EMPTY_DRAFT);
      probe.setCount(0);
      degraded.setNoCheckItems(null);
      plan.setPlan(null);
      plan.setGoalVersion(undefined);
      session.setLoadError(null);
      dispatch({ type: "phase", phase: response.phase });
      if (response.phase === "probe") await nextProbe(sid, g);
      else if (response.phase === "plan") await loadPlan(sid, g);
      requestAnimationFrame(() => { if (g === gen.current) goal.buttonRef.current?.focus(); });
    } catch (error) {
      if (g !== gen.current) return;
      goal.setError(humanizeError(error, "Couldn't save your goal. Try again."));
      if (extractErrorDetail(error).status === 409) {
        try {
          const latest = await getLoopSessionStatus(sid, userId);
          if (g !== gen.current) return;
          applyStatus(sid, latest);
          if (!["probe", "plan"].includes(statusPhase(latest))) {
            goal.setEditorOpen(false);
            toast.info(humanizeError(error, "This session's plan has started. Choose New session to set a different goal."));
          }
        } catch { /* keep the draft and error available for retry */ }
      }
    } finally {
      if (g === gen.current) goal.setBusy(false);
    }
  };

  const approvePlan = async () => {
    const concepts = plan.plan;
    if (!sessionId || !concepts || concepts.length === 0 || plan.busy) return;
    focusAfterRef.current = "teaching";
    const g = gen.current;
    plan.setBusy(true);
    try {
      const ids = concepts.map((concept) => concept.node_id);
      const r = plan.goalVersion === undefined
        ? await approveLoopPlan(sessionId, userId, ids)
        : await approveLoopPlan(sessionId, userId, ids, plan.goalVersion);
      if (g === gen.current) {
        dispatch({ type: "phase", phase: r.phase });
        // the panel and the phase line follow the approved order from its first concept
        plan.setApproved({ concepts, cursor: 0 });
        goal.setProgress((current) => current?.status === "continue_available" ? null : current);
        // spec §13 A138: the first segment opens on its ungraded guess; with
        // none, the tutor starts teaching the plan's first concept at once
        prompts.show(r.prequestion);
        if (!r.prequestion?.question_hash && concepts[0]) send(`Teach me about ${concepts[0].concept_name}.`);
      }
    } catch (err) {
      if (g !== gen.current) return;
      // A 409 (the plan changed) reloads it with its own inline error and retry.
      const stale = extractErrorDetail(err).status === 409;
      reportError(err, "Couldn't save the plan.", { shownInline: stale });
      if (g !== gen.current) return;
      if (stale) {
        plan.setPlan(null);
        session.setLoadError("plan");
        await retryLearningScope();
      }
    } finally {
      if (g === gen.current) plan.setBusy(false);
    }
  };

  return { submitProbe, applyProbeAnswer, saveGoal, approvePlan };
}

/** The concepts of this course the student's own graph has (never a subject root):
 *  the only node ids a goal may name (K05). */
function ownConceptIds(nodes: readonly GraphNode[], courseId: string): Set<string> {
  return new Set(nodes.filter((n) => n.course_id === courseId && !n.is_subject_root).map((n) => n.id));
}
