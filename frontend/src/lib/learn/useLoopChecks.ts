"use client";
/**
 * The posed check: getting one ("Check me"), asking for a hint, answering it,
 * and finishing a grade the server saved before its feedback stream ran.
 *
 * The attempt box grades only through /check/answer/stream, never as a chat
 * turn (A16). A hint is the gate's decision, not the screen's: /hint grants (or
 * denies) the rung, and only a granted rung is spent on the hint turn — a
 * failed text request retries /action alone, never asking for another rung.
 */

import { useEffect, useRef } from "react";
import {
  answerLoopProbe, nextLoopCheck, postLoopAttempt, requestLoopHint, requestLoopHintTurn,
  skipLoopChatCheck, streamLoopCheckAnswer, type LoopCheckAnswer, type LoopCheckItem,
  type LoopLearnerState, type LoopProbeAnswerResult,
} from "@/lib/api";
import { hintDenial } from "@/components/learn/loopShared";
import { answerLine, poseRow } from "@/components/learn/tutor/answered";
import { chatCheck } from "@/components/learn/tutor/quickCheck";
import { conceptAt } from "@/components/learn/tutor/sessionView";
import { FEEDBACK_PENDING_COPY, checkMeFailure, checkMeNote } from "@/components/learn/checkNote";
import type { Draft } from "@/components/learn/loopShared";
import type { HintLadderView } from "@/components/learn/question/HintLadder";
import { EMPTY_DRAFT, asMsg, draftAnswer, groundedExtra } from "./messages";
import { hintTurnEvents } from "./machine";
import type { LoopUiState } from "./machine";
import type { LoopCore } from "./useLoopCore";
import type { LoopGraphState } from "./useLoopGraph";
import type { LoopSessionState } from "./useLoopSession";
import type { LoopGoalState } from "./useLoopGoal";
import type { LoopProbeState } from "./useLoopProbe";
import type { LoopPlanState } from "./useLoopPlan";
import type { LoopAttemptState } from "./useLoopAttempt";
import type { LoopPromptState } from "./useLoopPrompts";
import type { LoopChatState } from "./useLoopChat";
import type { LoopSync } from "./useLoopSync";
import type { LoopTurns } from "./useLoopTurns";

/** What an answered check files in the log (`tutor/answered`'s posed card). */
interface PosedCard {
  anchor: string | null;
  answerId: string;
  item: LoopCheckItem;
  draft: Draft;
  ladder: HintLadderView;
  concept: string | null;
  idk: boolean;
}

export interface LoopChecksInput {
  core: LoopCore;
  state: LoopUiState;
  interceptCrisis: (payload: unknown) => boolean;
  sync: LoopSync;
  turns: LoopTurns;
  graph: LoopGraphState;
  session: LoopSessionState;
  goal: LoopGoalState;
  probe: LoopProbeState;
  plan: LoopPlanState;
  attempt: LoopAttemptState;
  prompts: LoopPromptState;
  chat: LoopChatState;
  /** Node id → concept name, for the status line and the filed card. */
  conceptNames: Map<string, string>;
  /** K08: the concept the session is on. */
  currentNodeId: string | null;
  /** tutor/quickCheck.ts: the concept a chat is about — its quick checks'.
   *  Null outside a chat, so "Check me" is the plan's next check. */
  chatTarget: { id: string; name: string } | null;
  /** A chat's concept has no check left (its last was posed, or none was):
   *  "Check me" stops offering it (tutor/useSessionShell.ts `spent`). */
  chatCheckSpent: (sid: string, nodeId: string) => void;
  hintLadder: { view: HintLadderView; add: (rung: number | undefined, reply: string) => void; setWaitS: (s: number | null) => void };
  verdictSkill: { snapshot: (state: Record<string, LoopLearnerState>) => void };
  answeredChecks: { posed: (card: PosedCard) => void };
  /** Shared with the check-in: a saved probe grade finishes the same way. */
  applyProbeAnswer: (r: LoopProbeAnswerResult, g: number) => Promise<void>;
}

export interface LoopChecks {
  /** "Check me" (/check/next). */
  checkMe: (opts?: { afterClosedCheck?: boolean }) => Promise<void>;
  /** A check's answer: the card's pick, or (`typed`) a written one from the composer. */
  submitAttempt: (idk: boolean, typed?: string) => Promise<void>;
  askHint: () => Promise<void>;
  /** Finish a grade the server saved before its feedback stream ran. */
  recoverGrade: () => Promise<void>;
  /** A chat's quick check, skipped: nothing is graded, the chat carries on. */
  skipQuickCheck: () => Promise<void>;
}

export function useLoopChecks(input: LoopChecksInput): LoopChecks {
  const {
    core, state, interceptCrisis, sync, turns, graph, session, goal, probe,
    plan, attempt, prompts, chat, conceptNames, currentNodeId, chatTarget, chatCheckSpent, hintLadder, verdictSkill,
    answeredChecks, applyProbeAnswer,
  } = input;
  const { userId, gen, turnEpoch, mounted, focusAfterRef, dispatch, holdComposerFocus } = core;
  const { loadPlan, reportError, reconcile } = sync;
  const { sessionId } = session;
  const item = state.item;

  /** "Check me": a plan's next check, or a chat's quick check on the concept it
   *  is about (tutor/quickCheck.ts). */
  const askCheck = (sid: string) => (chatTarget
    ? chatCheck(sid, userId, chatTarget.id, (nodeId) => chatCheckSpent(sid, nodeId))
    : nextLoopCheck(sid, userId));

  /** "Check me". `afterClosedCheck`: the server just closed the
   *  check an answer was for (CHECK_CLOSED_COPY), so a saved grade this render
   *  still shows is already gone and does not hold the next check back. */
  const checkMe = async ({ afterClosedCheck = false }: { afterClosedCheck?: boolean } = {}) => {
    if (!sessionId || attempt.checkBusy || attempt.feedbackPending || session.starting || goal.scopeLoading || (attempt.pendingGrade && !afterClosedCheck)) return;
    focusAfterRef.current = "check-me"; // a posed check, or a new plan, takes focus first
    const g = gen.current;
    const epoch = ++turnEpoch.current;
    attempt.setCheckBusy(true);
    attempt.setNote(null);
    try {
      const r = await askCheck(sessionId);
      if (g !== gen.current || epoch !== turnEpoch.current) return;
      goal.applyScope(r);
      if (r.approved_plan) plan.setApproved(r.approved_plan); // K08: activation moved past a concept
      if (r.pending_grade) {
        attempt.setPendingGrade(r.pending_grade);
        dispatch({ type: "check", item: null });
        dispatch({ type: "phase", phase: r.phase });
        return;
      }
      if (r.check && r.goal_progress === undefined) goal.setProgress(null);
      if (r.phase === "plan") {
        // A completed goal frontier may unlock a fresh prerequisite/target.
        // Drop the old plan before reading the new one; approval stays explicit.
        attempt.invalidateHint();
        dispatch({ type: "check", item: null });
        plan.setPlan(null);
        plan.setGoalVersion(undefined);
        dispatch({ type: "phase", phase: "plan" });
        await loadPlan(sessionId, g);
        return;
      }
      dispatch({ type: "phase", phase: r.phase });
      if (r.check) {
        prompts.setSelfExplain(null); // spec §13 A139: the new check supersedes an open "why" prompt
        turns.applyActivated(r.check);
      } else attempt.setNote(checkMeNote(r, conceptNames)); // why nothing was posed
    } catch (err) {
      if (g !== gen.current || epoch !== turnEpoch.current) return;
      const failed = checkMeFailure(err);
      if (failed === "feedback") {
        dispatch({ type: "check", item: null });
        dispatch({ type: "phase", phase: "feedback" });
        attempt.setFeedbackPending(true);
        attempt.setNote(FEEDBACK_PENDING_COPY);
        return;
      }
      if (failed) attempt.setNote(failed.note); // #866 K35: this concept's check waits (the banner says why)
      reportError(err, "Couldn't get a check question.");
    } finally {
      if (g === gen.current) attempt.setCheckBusy(false);
    }
  };

  const submitAttempt = async (idk: boolean, typed?: string) => {
    if (!sessionId || !item || attempt.busy || attempt.pendingGrade || attempt.hintBusy) return;
    focusAfterRef.current = "answered";
    const g = gen.current;
    const draft = typed === undefined ? attempt.draft : { ...attempt.draft, answer: typed };
    // an idk states no confidence (spec §13 A127)
    const a: LoopCheckAnswer = idk ? { idk: true } : draftAnswer(draft, item.format);
    const answerMsg = asMsg("user", answerLine(item, draft, idk));
    chat.push(answerMsg);
    // the check's turn stays in the log where it was posed, as the record, once
    // graded; its verdict goes under the feedback that follows this answer
    answeredChecks.posed({
      anchor: poseRow(chat.messages, item.prompt), answerId: answerMsg.id, item, draft,
      ladder: hintLadder.view, concept: chatTarget?.name ?? conceptAt(conceptNames, currentNodeId, null), idk,
    });
    verdictSkill.snapshot(state.learnerState); // the skill change's "before"
    attempt.setBusy(true);
    let checkClosed = false;
    const res = await turns.runTurn(
      (h) => streamLoopCheckAnswer(sessionId, userId, item.question_hash, a, h),
      { submission: true, onCheckClosed: () => { checkClosed = true; } },
    );
    if (g === gen.current) attempt.setBusy(false);
    // not graded (stopped, refused, failed): a written answer goes back into the composer
    if (!res && typed !== undefined && g === gen.current) chat.seedDraft(typed);
    if (res?.graded) void graph.refresh();
    if (checkClosed && g === gen.current) void checkMe({ afterClosedCheck: true });
  };

  const askHint = async () => {
    if (!sessionId || !item || attempt.hintBusy) return;
    const g = gen.current;
    const request = ++attempt.hintEpoch.current;
    const ownsHint = () => mounted.current && g === gen.current && request === attempt.hintEpoch.current;
    const qh = item.question_hash;
    holdComposerFocus();
    attempt.setHintBusy(true);
    attempt.setHint(null);
    try {
      // The draft is the student's work: record it as an attempt first so the
      // hint gate can see it (judged for the gate only; never stored or graded).
      const draft = (item.format === "mc_reason"
        ? [attempt.draft.option, attempt.draft.reason].filter(Boolean).join(" — ")
        : attempt.draft.answer).trim();
      const grant = attempt.earnedHint.current;
      let rung = grant?.questionHash === qh ? grant.rung : undefined; // the ladder's step
      if (!grant || grant.sessionId !== sessionId || grant.questionHash !== qh) {
        let waitS: number | undefined; // K32: time alone kept the draft from counting
        if (draft && attempt.countedAttempt.current !== `${qh}:${draft}`) {
          const recorded = await postLoopAttempt(sessionId, userId, qh, draft);
          if (!ownsHint()) return;
          if (interceptCrisis(recorded)) { attempt.setDraft(EMPTY_DRAFT); return; } // no hint, nothing counted
          if (recorded.counted) attempt.countedAttempt.current = `${qh}:${draft}`;
          waitS = recorded.wait_s;
        }
        const r = await requestLoopHint(sessionId, userId, qh);
        if (!ownsHint()) return;
        if (r.denied) {
          attempt.setHint({ denied: hintDenial(r.denied, r.lifts, waitS) });
          hintLadder.setWaitS(waitS ?? null);
          return;
        }
        if (typeof r.rung === "number") {
          rung = r.rung;
          // The gate already granted/recorded this rung. A failed text request
          // retries only /action, never grants another rung or repeats effort.
          attempt.earnedHint.current = { sessionId, questionHash: qh, rung: r.rung };
          attempt.setHintRetry(true);
        }
      }
      const t = await requestLoopHintTurn(sessionId, userId);
      if (!ownsHint()) return;
      attempt.earnedHint.current = null;
      attempt.setHintRetry(false);
      // In the card while the item is current; the log hides this row until then
      // (the server saved it as an assistant row, so a reload shows it there).
      attempt.setHint({ reply: t.reply });
      hintLadder.add(rung, t.reply);
      chat.push(asMsg("assistant", t.reply, groundedExtra(t)));
      // spec §13 A139: a worked example or a shown solution asks "why" — a
      // served hint turn closes an older prompt and may open a new one
      prompts.setExplainSaved(false);
      prompts.setSelfExplain(t.self_explain ?? null);
      // K33: a hint turn is a served turn too — the focus concept
      hintTurnEvents(t).forEach(dispatch);
    } catch (err) {
      if (ownsHint()) reportError(err, "Couldn't get a hint.");
    } finally {
      if (ownsHint()) attempt.setHintBusy(false);
    }
  };

  // Spec §13 A122: an item that opens on its worked example (a novice without
  // the prerequisite — the server's `worked_first`) asks for it at once, before
  // any attempt: the same /hint + hint turn as the button, once per posed item.
  // The server still decides — /hint grants H4 with no attempt only while the
  // example is owed — and the example is a leak-checked turn like any hint.
  const workedAsked = useRef<string | null>(null);
  useEffect(() => {
    if (!sessionId || !item?.worked_first || attempt.hintBusy || attempt.busy || attempt.feedbackPending || attempt.pendingGrade) return;
    const key = `${sessionId}:${item.question_hash}`;
    if (workedAsked.current === key) return;
    workedAsked.current = key;
    void askHint();
  });

  const recoverGrade = async () => {
    if (!sessionId || !attempt.pendingGrade || session.starting || goal.scopeLoading || probe.busy || attempt.busy || chat.streaming) return;
    const sid = sessionId;
    const saved = attempt.pendingGrade;
    const g = gen.current;
    focusAfterRef.current = saved.kind === "check" ? "answered" : "probe-answer";
    if (saved.kind === "check") {
      verdictSkill.snapshot(state.learnerState);
      attempt.setBusy(true);
      let checkClosed = false;
      const result = await turns.runTurn(
        (handlers) => streamLoopCheckAnswer(sid, userId, saved.question_hash, { idk: false }, handlers),
        { submission: true, onCheckClosed: () => { checkClosed = true; } },
      );
      if (g !== gen.current) return;
      attempt.setBusy(false);
      if (result?.graded) void graph.refresh();
      if (checkClosed) void checkMe({ afterClosedCheck: true });
      return;
    }
    ++turnEpoch.current;
    probe.setBusy(true);
    probe.setNote(null);
    try {
      const result = await answerLoopProbe(sid, userId, saved.question_hash, { idk: false });
      if (g !== gen.current) return;
      await applyProbeAnswer(result, g);
    } catch (error) {
      if (g !== gen.current) return;
      reportError(error, "Couldn't finish checking the saved answer. Try again.");
      void reconcile(sid, g);
    } finally {
      if (g === gen.current) probe.setBusy(false);
    }
  };

  /** A chat's quick check, skipped: nothing is graded, the chat carries on. */
  const skipQuickCheck = async () => {
    if (!sessionId || !item || attempt.skipBusy || attempt.busy) return;
    const g = gen.current;
    attempt.setSkipBusy(true);
    try {
      await skipLoopChatCheck(sessionId, userId, item.question_hash);
      if (g !== gen.current) return;
      attempt.invalidateHint();
      attempt.setHint(null);
      attempt.setDraft(EMPTY_DRAFT);
      dispatch({ type: "check", item: null });
      dispatch({ type: "phase", phase: "teach" });
    } catch (err) {
      if (g === gen.current) reportError(err, "Couldn't skip the check.");
    } finally {
      if (g === gen.current) attempt.setSkipBusy(false);
    }
  };

  return { checkMe, submitAttempt, askHint, recoverGrade, skipQuickCheck };
}
