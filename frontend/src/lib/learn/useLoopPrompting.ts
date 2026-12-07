"use client";
/**
 * Answering the loop's two teaching prompts (spec §13 A138, A139).
 *
 * Neither is graded. The guess runs as a turn — the answer first, from code,
 * then why — and the "why" reply is stored for diagnosis only, never as
 * evidence and never as a misconception.
 */

import {
  postLoopSelfExplain, streamLoopPrequestionAnswer, type LoopPrequestionGuess,
} from "@/lib/api";
import { extractErrorDetail } from "@/lib/errorMessage";
import { renderGuess } from "@/components/learn/PrequestionCard";
import { SELF_EXPLAIN_GONE_DETAIL } from "./copy";
import { asMsg } from "./messages";
import type { LoopCore } from "./useLoopCore";
import type { LoopSessionState } from "./useLoopSession";
import type { LoopGoalState } from "./useLoopGoal";
import type { LoopPromptState } from "./useLoopPrompts";
import type { LoopChatState } from "./useLoopChat";
import type { LoopSync } from "./useLoopSync";
import type { LoopTurns } from "./useLoopTurns";

export interface LoopPromptingInput {
  core: LoopCore;
  interceptCrisis: (payload: unknown) => boolean;
  sync: LoopSync;
  turns: LoopTurns;
  session: LoopSessionState;
  goal: LoopGoalState;
  prompts: LoopPromptState;
  chat: LoopChatState;
}

export interface LoopPrompting {
  /** The guess at the segment's ungraded prequestion — or, once a guess is
   *  saved (`"explain"`), the owed explanation. */
  submitPrequestion: (guess: LoopPrequestionGuess | "explain") => Promise<void>;
  /** The reply to a "why" prompt, or Skip (`null`). */
  sendSelfExplain: (reply: string | null) => Promise<void>;
}

export function useLoopPrompting(input: LoopPromptingInput): LoopPrompting {
  const { core, interceptCrisis, sync, turns, session, goal, prompts, chat } = input;
  const { userId, gen, focusAfterRef } = core;
  const { reportError } = sync;
  const { sessionId } = session;

  /** Spec §13 A138: then, in the same stream, the explanation turn: the answer
   *  first (from code), then why. Nothing is graded. A stream that does not
   *  settle re-reads the session (the guess may be saved: the card then offers
   *  the explanation). */
  const submitPrequestion = async (guess: LoopPrequestionGuess | "explain") => {
    if (!sessionId || !prompts.prequestion || prompts.guessBusy || chat.streaming || session.starting || goal.scopeLoading) return;
    focusAfterRef.current = "turn"; // the explanation is a tutor turn: then the composer
    const g = gen.current;
    const pq = prompts.prequestion;
    const body: LoopPrequestionGuess = guess === "explain" ? { no_idea: false } : guess;
    if (guess !== "explain") chat.push(asMsg("user", renderGuess(guess)));
    prompts.setGuessBusy(true);
    await turns.runTurn(
      (h) => streamLoopPrequestionAnswer(sessionId, userId, pq.question_hash, body, h),
      { submission: true },
    );
    if (g === gen.current) prompts.setGuessBusy(false);
  };

  /** Spec §13 A139: stored for diagnosis only — never graded. A prequestion the
   *  prompt was holding back (the next segment's, A138: one open prompt at a
   *  time) comes back with it. */
  const sendSelfExplain = async (reply: string | null) => {
    if (!sessionId || !prompts.selfExplain || prompts.explainBusy) return;
    const g = gen.current;
    const prompt = prompts.selfExplain;
    // the card goes: lost focus returns to the card's answer, or Continue
    focusAfterRef.current = "answered";
    prompts.setExplainBusy(true);
    try {
      const r = await postLoopSelfExplain(
        sessionId, userId, prompt.prompt_id, reply === null ? { skip: true } : { reply, skip: false },
      );
      if (g !== gen.current) return;
      if (interceptCrisis(r)) return; // the card instead: nothing was recorded, the prompt stays
      prompts.setSelfExplain(null);
      if (reply !== null) {
        chat.push(asMsg("user", reply));
        prompts.setExplainSaved(true);
      }
      if (r.recorded) prompts.show(r.prequestion);
    } catch (err) {
      if (g !== gen.current) return;
      const { status, detail } = extractErrorDetail(err);
      if (status === 409 && detail === SELF_EXPLAIN_GONE_DETAIL) {
        prompts.setSelfExplain(null); // a later turn already closed it
        return;
      }
      reportError(err, "Couldn't save your explanation.");
    } finally {
      if (g === gen.current) prompts.setExplainBusy(false);
    }
  };

  return { submitPrequestion, sendSelfExplain };
}
