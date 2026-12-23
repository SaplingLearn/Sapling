"use client";
/**
 * The loop's streamed turns: a chat message, a check answer, a guess's
 * explanation — every SSE turn runs through `runTurn`.
 *
 * Abort is cooperative, so a queued event may arrive after Stop or a session
 * switch: only the currently owned, live stream may change the learner UI.
 * `applyServedTurn` is the one place a `done` is applied, and `failedTurn` the
 * one place a turn that threw is: what streamed stays, marked interrupted; a
 * submission that may have been graded is re-read; then the error is routed.
 */

import { useCallback, useEffect } from "react";
import {
  loopPauseOf, streamLoopChat,
  type LoopCheckItem, type LoopTurnResult, type StreamChatHandlers,
} from "@/lib/api";
import { extractErrorDetail } from "@/lib/errorMessage";
import { crisisSupportIn } from "@/lib/crisisSupport";
import { dwellArm } from "@/lib/hypercorrectionDwell";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { useToast } from "@/components/ToastProvider";
import { sessionRefusal } from "@/components/learn/sessionErrors";
import { dropInterruptedTurn } from "@/components/learn/chatRetry";
import type { ChatArtifactsTurn } from "@/components/learn/tutor/useChatArtifacts";
import type { TurnActivity } from "@/components/learn/tutor/useTurnActivity";
import { ALREADY_GRADED_DETAIL, checkClosedCopy } from "./copy";
import { EMPTY_DRAFT, asMsg, groundedExtra } from "./messages";
import { isGradedTurn } from "./machine";
import type { LoopCore } from "./useLoopCore";
import type { LoopChatState } from "./useLoopChat";
import type { LoopAttemptState } from "./useLoopAttempt";
import type { LoopPlanState } from "./useLoopPlan";
import type { LoopPromptState } from "./useLoopPrompts";
import type { LoopSessionState } from "./useLoopSession";
import type { LoopGoalState } from "./useLoopGoal";
import type { LoopSync } from "./useLoopSync";

/** What one turn needs told about it beyond its own stream. */
export interface RunTurnOptions {
  submission?: boolean;
  onPaused?: () => void;
  retryText?: string;
  onCheckClosed?: () => void;
  /** True: the error is answered (a chat's start that opened nothing). */
  onError?: (err: unknown) => boolean;
}

export interface LoopTurnsInput {
  core: LoopCore;
  toast: ReturnType<typeof useToast>;
  /** The node the last `learner_state` event named. */
  focusNodeId: string | null;
  sync: LoopSync;
  chat: LoopChatState;
  attempt: LoopAttemptState;
  plan: LoopPlanState;
  prompts: LoopPromptState;
  session: LoopSessionState;
  goal: LoopGoalState;
  /** The artifacts a turn makes (tutor/useChatArtifacts.tsx) and its activity
   *  trail (tutor/useTurnActivity.ts): both ride every streamed turn. */
  artifactTurn: ChatArtifactsTurn;
  trailTurn: TurnActivity;
}

export interface LoopTurns {
  /** A check the server activated (a teach turn's done.check, or "Check me"). */
  applyActivated: (check: LoopCheckItem | null | undefined) => void;
  runTurn: (run: (h: StreamChatHandlers) => Promise<LoopTurnResult>, options?: RunTurnOptions) => Promise<LoopTurnResult | null>;
  send: (text: string, files?: ChatMsg["attachments"], imageIds?: readonly string[]) => void;
  stop: () => void;
  retryTurn: (m: ChatMsg) => void;
}

export function useLoopTurns(input: LoopTurnsInput): LoopTurns {
  const { core, toast, focusNodeId, sync, chat, attempt, plan, prompts, session, goal, artifactTurn, trailTurn } = input;
  const { gen, sessionRef, turnEpoch, mounted, streamAbortRef, focusAfterRef, dispatch } = core;
  const { reconcile, reportError } = sync;
  const { messages, setMessages, push, setStreamingText, seedDraft, streamingText } = chat;
  const {
    setDraft: setAttempt, setHint, setVerdict, setDwellMs, setPendingGrade, setNote: setCheckNote,
    setFeedbackPending, feedbackPending, invalidateHint, pendingGrade, hintBusy,
  } = attempt;
  const { setApproved } = plan;
  const { setPrequestion, setSelfExplain, setExplainSaved, show: showPrequestion } = prompts;
  const { sessionId, starting, setStartCrisis } = session;
  const { scopeLoading } = goal;

  // The screen is going: a stream still open is dropped (its events are
  // already refused by `ownsTurn`, but the request itself need not finish).
  useEffect(() => () => streamAbortRef.current?.abort(), [streamAbortRef]);

  /** The pose, which the server also saved as an assistant row. The document is
   *  now in `check` (PKG-07 `_phase_for`), whatever the turn's own phase. */
  const applyActivated = useCallback((check: LoopCheckItem | null | undefined) => {
    if (!check?.prompt) return;
    invalidateHint();
    dispatch({ type: "check", item: check });
    dispatch({ type: "phase", phase: "check" });
    push(asMsg("assistant", check.prompt));
    setAttempt(EMPTY_DRAFT);
    setHint(null);
    setCheckNote(null);
  }, [invalidateHint, dispatch, push, setAttempt, setHint, setCheckNote]);

  /** A served turn's `done` (the crisis card aside): the final reply, the grade,
   *  the phase, learner state, the next check, the teach prompts and the budget. */
  const applyServedTurn = useCallback((
    res: LoopTurnResult,
    { submission, streamed, hardSeen }: { submission: boolean; streamed: string; hardSeen: boolean },
  ) => {
    // done.reply is always the final, leak-stripped text (A46) — never the tokens
    const text = res.reply ?? streamed;
    const extra = { ...groundedExtra(res), ...artifactTurn.served(res.artifact), ...trailTurn.served(res) };
    if (text) push(asMsg("assistant", text, extra));
    // #761 (B4): a replay re-sends a reply the server already persisted —
    // {reply, graph_update, mastery_changes: [], replayed: true}, no phase,
    // check or learner state. Its turn's state changes already happened, so
    // an absent field here is not a "clear": nothing else is applied.
    if (res.replayed) return;
    if (res.approved_plan) setApproved(res.approved_plan); // K08: the server moved the plan's cursor
    if (submission && res.graded) {
      setVerdict(res.verdict ? { verdict: res.verdict, nodeId: res.learner_state?.[0]?.node_id ?? focusNodeId, credit: res.credit, reasons: res.credit_reasons, correctOption: res.correct_option ?? null } : null);
      setDwellMs(dwellArm(res.feedback_dwell_ms));
      setPendingGrade(null);
      // graded — correct, not yet, idk, or a refusal the server graded as idk:
      // the item takes no more answers
      dispatch({ type: "check", item: null });
      setAttempt(EMPTY_DRAFT);
      setHint(null);
    }
    if (res.phase) dispatch({ type: "phase", phase: res.phase });
    setFeedbackPending(false); // only a successful done means feedback was served
    setCheckNote(null);
    for (const learnerState of res.learner_state ?? []) {
      dispatch({ type: "learner_state", state: learnerState, graded: isGradedTurn(res) }); // W3.2
    }
    applyActivated(res.check);
    // spec §13 A138/A139: a served turn closes any open guess or "why" prompt
    // (the server superseded it) and may open new ones
    setSelfExplain(res.self_explain ?? null);
    setPrequestion(null);
    showPrequestion(res.prequestion);
    if (res.budget?.level === "hard") {
      dispatch({ type: "budget", level: "hard", resetAt: res.budget.reset_at, sessionCapped: res.budget.session_capped, pauseNovice: res.budget.pause_novice });
    } else if (!hardSeen) {
      dispatch({ type: "budget_clear" }); // a tutor turn got through
    }
  }, [
    applyActivated, showPrequestion, focusNodeId, dispatch, push, setApproved, setVerdict, setDwellMs,
    setPendingGrade, setAttempt, setHint, setFeedbackPending, setCheckNote, setSelfExplain, setPrequestion,
    artifactTurn, trailTurn,
  ]);

  /** The check an answer was for is gone server-side (current is null): free the
   *  box, say why, and let the caller select another check. */
  const dropClosedCheck = useCallback((copy: string, then?: () => void) => {
    setPendingGrade(null);
    dispatch({ type: "check", item: null });
    setAttempt(EMPTY_DRAFT);
    setHint(null);
    toast.info(copy);
    then?.();
  }, [toast, dispatch, setPendingGrade, setAttempt, setHint]);

  /** A turn that threw while this screen still owns it. */
  const failedTurn = useCallback((err: unknown, t: {
    submission: boolean; recover: boolean; sid: string | null; g: number; epoch: number;
    streamed: string; hardSeen: boolean; aborted: boolean; onPaused?: () => void; retryText?: string;
    onCheckClosed?: () => void;
  }) => {
    const { status, detail } = extractErrorDetail(err);
    const closed = sessionRefusal(status, detail) === "closed"; // reportError shows the close
    const checkClosed = checkClosedCopy(t.submission, status, detail);
    // ADR 0020: what streamed stays, marked interrupted; a chat message the tutor
    // never answered offers Retry (a pause gives it back through onPaused, a
    // close has nothing to retry), and after an error it is back in the composer.
    const retryText = t.hardSeen || loopPauseOf(err) || closed ? undefined : t.retryText;
    if (t.streamed || retryText) push({ ...asMsg("assistant", t.streamed), interrupted: true, retryText });
    if (retryText && !t.aborted) seedDraft(retryText);
    // The grade lands BEFORE the feedback stream starts: a submission that did
    // not settle (409 already graded, a mid-stream error, Stop) re-reads the
    // session so the answer box never sticks on a graded item.
    if (t.recover && t.sid && !closed && !checkClosed) void reconcile(t.sid, t.g, t.epoch);
    if (t.aborted) return;
    if (checkClosed) {
      dropClosedCheck(checkClosed, t.onCheckClosed);
      return;
    }
    // At the hard level the stream ends with no `done`: that is the pause, not an error.
    if (t.hardSeen) {
      t.onPaused?.();
      return;
    }
    if (t.submission && status === 409 && detail === ALREADY_GRADED_DETAIL) return;
    if (loopPauseOf(err)) t.onPaused?.(); // a pause: reportError shows the pause banner
    reportError(err, "The tutor couldn't answer. Try again.");
  }, [reconcile, reportError, dropClosedCheck, push, seedDraft]);

  const runTurn = useCallback(async (
    run: (h: StreamChatHandlers) => Promise<LoopTurnResult>,
    { submission = false, onPaused, retryText, onCheckClosed, onError }: RunTurnOptions = {},
  ): Promise<LoopTurnResult | null> => {
    // A hint may still be in flight when the learner submits: its previous
    // phase/question must never overwrite the newer turn. A chat turn waits for
    // a hint instead (F7: the composer is held) and keeps an earned hint's grant
    // — the server raised the rung and charged it; the item is still posed.
    if (submission) invalidateHint();
    streamAbortRef.current?.abort();
    const controller = new AbortController();
    streamAbortRef.current = controller;
    const g = gen.current;
    const sid = sessionRef.current;
    const epoch = ++turnEpoch.current;
    const recoveringFeedback = feedbackPending;
    let feedbackStarted = false;
    let streamed = "";
    let hardSeen = false;
    setExplainSaved(false);
    // Abort is cooperative: a queued event may arrive after Stop or a session
    // switch. Only the currently owned, live stream may change the learner UI.
    const ownsTurn = () => mounted.current && g === gen.current && streamAbortRef.current === controller;
    const acceptsEvents = () => ownsTurn() && !controller.signal.aborted;
    setStreamingText("");
    const handlers: StreamChatHandlers = {
      signal: controller.signal, ...artifactTurn.handlers(acceptsEvents), ...trailTurn.handlers(acceptsEvents),
      onToken: (d) => {
        if (!acceptsEvents()) return;
        streamed += d;
        setStreamingText(streamed);
      },
      // A46: discard every token streamed so far; the current text follows
      onRetract: () => {
        if (!acceptsEvents()) return;
        streamed = "";
        setStreamingText("");
      },
      onPhase: (p) => {
        if (!acceptsEvents()) return;
        dispatch({ type: "phase", phase: p });
        setFeedbackPending(p === "feedback");
        if (p === "feedback") {
          setPendingGrade(null);
          feedbackStarted = true; // the server committed the grade before this stream
          dispatch({ type: "check", item: null });
          setAttempt(EMPTY_DRAFT);
          setHint(null);
        }
      },
      onCheck: (c) => { if (acceptsEvents()) dispatch({ type: "check", item: c }); },
      onLearnerState: (s) => { if (acceptsEvents()) dispatch({ type: "learner_state", state: s }); },
      onBudget: (b) => {
        if (!acceptsEvents()) return;
        if (b.level === "hard") hardSeen = true;
        dispatch({ type: "budget", level: b.level, resetAt: b.reset_at, sessionCapped: b.session_capped, pauseNovice: b.pause_novice });
      },
    };
    try {
      // K10: a result is the saved turn — Stop pressed after `done`, while its
      // reply was still typing out, keeps it (the loop streams resolve with it)
      const res = await run(handlers);
      if (!ownsTurn()) return null;
      // docs/safety/crisis-support.md: the card instead of a tutor turn — nothing
      // was graded or recorded, so phase, check item and learner state stay as
      // they were (an answered item stays posed)
      const crisisSupport = crisisSupportIn(res);
      if (crisisSupport) {
        if (sessionRef.current) push({ ...asMsg("assistant", res.reply ?? ""), crisisSupport });
        else setStartCrisis(crisisSupport); // a chat's start the card answered: it opened no chat
        if (submission) setAttempt(EMPTY_DRAFT);
        setCheckNote(null);
        return res;
      }
      applyServedTurn(res, { submission, streamed, hardSeen });
      return res;
    } catch (err) {
      if (!ownsTurn() || onError?.(err)) return null;
      failedTurn(err, {
        submission, recover: submission || feedbackStarted || recoveringFeedback, sid, g, epoch,
        streamed, hardSeen, aborted: controller.signal.aborted, onPaused, retryText, onCheckClosed,
      });
      return null;
    } finally {
      if (streamAbortRef.current === controller) {
        streamAbortRef.current = null;
        setStreamingText(null);
      }
    }
  }, [
    invalidateHint, feedbackPending, applyServedTurn, failedTurn, dispatch, push, gen, sessionRef,
    turnEpoch, mounted, streamAbortRef, setExplainSaved, setStreamingText, setFeedbackPending,
    setPendingGrade, setAttempt, setHint, setCheckNote, setStartCrisis, artifactTurn, trailTurn,
  ]);

  const send = (text: string, files?: ChatMsg["attachments"], imageIds: readonly string[] = []) => {
    // A budget pause does not stop a message: the server screens it for a crisis
    // before any budget or rate limit, so a paused student in crisis still gets
    // the support card (docs/safety/crisis-support.md). Anything else the pause
    // answers with no reply, and the message goes back into the composer. While
    // a hint loads, nothing is sent: the hint the server already charged for
    // would be lost (F7).
    if (!sessionId || starting || scopeLoading || pendingGrade || hintBusy) return;
    focusAfterRef.current = "turn"; // a check the turn poses takes focus first
    const userMsg = asMsg("user", text, {
      ...(files?.length ? { attachments: files } : {}),
      // The thumbnails under the bubble are drawn from the ids the turn
      // carries; the server knows their sizes, and the bubble does not need them.
      ...(imageIds.length ? { screenshots: imageIds.map((id) => ({ id })) } : {}),
    });
    push(userMsg);
    // Only what there is goes on the wire: a plain message is still the
    // four-argument call it has always been.
    const docIds = files?.map((f) => f.id) ?? [];
    void runTurn(
      (h) => (imageIds.length
        ? streamLoopChat(sessionId, core.userId, text, h, docIds, imageIds)
        : docIds.length
          ? streamLoopChat(sessionId, core.userId, text, h, docIds)
          : streamLoopChat(sessionId, core.userId, text, h)),
      {
        retryText: text,
        onPaused: () => {
          setMessages((prev) => prev.filter((m) => m.id !== userMsg.id));
          seedDraft(text);
        },
      },
    );
  };

  const stop = () => streamAbortRef.current?.abort();

  /** ADR 0020 Retry: the failed pair leaves the log and the message is sent again
   *  (and leaves the composer, if it is still there unchanged, so it is not sent twice). */
  const retryTurn = (m: ChatMsg) => {
    const text = m.retryText;
    if (!text || streamingText !== null || !sessionId || starting || scopeLoading || pendingGrade || hintBusy) return;
    setMessages((prev) => dropInterruptedTurn(prev, m.id, text));
    if (core.composerRef.current?.value === text) seedDraft("");
    // with the files AND screenshots it carried
    const was = messages.findLast((u) => u.role === "user" && u.content === text);
    send(text, was?.attachments, was?.screenshots?.map((sh) => sh.id) ?? []);
  };

  return { applyActivated, runTurn, send, stop, retryTurn };
}
