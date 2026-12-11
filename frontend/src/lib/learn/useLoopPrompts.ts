"use client";
/**
 * The loop's two teaching prompts (spec §13 A138, A139): the segment's
 * ungraded opening guess and the "why" prompt that asks the student to explain.
 *
 * Both are server-driven — a served turn closes them and may open new ones — and
 * at most one is open at a time. `show` mirrors a pose the server has already
 * saved as an assistant row, so the log holds it (and hides it while the card
 * shows it).
 *
 * State only — `useLoopPrompting` owns /prequestion/answer and /self-explain.
 */

import { useCallback, useState } from "react";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { LoopPrequestion, LoopSelfExplain } from "@/lib/api";
import { asMsg } from "./messages";

export interface LoopPromptState {
  prequestion: LoopPrequestion | null;
  setPrequestion: (pq: LoopPrequestion | null) => void;
  /** Spec §13 A138 (review fix): an unanswered guess card holds the composer. */
  guessCardOpen: boolean;
  guessBusy: boolean;
  setGuessBusy: (busy: boolean) => void;
  selfExplain: LoopSelfExplain | null;
  setSelfExplain: (prompt: LoopSelfExplain | null) => void;
  explainBusy: boolean;
  setExplainBusy: (busy: boolean) => void;
  /** Z60: unsent "why" text holds the chat. */
  explainDraft: boolean;
  setExplainDraft: (held: boolean) => void;
  explainSaved: boolean;
  setExplainSaved: (saved: boolean) => void;
  /** A guess the server just posed, with its saved pose mirrored into the log. */
  show: (pq: LoopPrequestion | null | undefined) => void;
  reset: () => void;
}

/** `push` appends one row to the conversation (`useLoopChat`'s stable append). */
export function useLoopPrompts(push: (row: ChatMsg) => void): LoopPromptState {
  const [prequestion, setPrequestion] = useState<LoopPrequestion | null>(null);
  const [guessBusy, setGuessBusy] = useState(false);
  const [selfExplain, setSelfExplain] = useState<LoopSelfExplain | null>(null);
  const [explainBusy, setExplainBusy] = useState(false);
  const [explainDraft, setExplainDraft] = useState(false);
  const [explainSaved, setExplainSaved] = useState(false);

  const show = useCallback((pq: LoopPrequestion | null | undefined) => {
    if (!pq?.question_hash) return;
    setPrequestion(pq);
    if (pq.text) push(asMsg("assistant", pq.text));
  }, [push]);

  const reset = useCallback(() => {
    setPrequestion(null);
    setGuessBusy(false);
    setSelfExplain(null);
    setExplainBusy(false);
    setExplainSaved(false);
  }, []);

  return {
    prequestion, setPrequestion, guessCardOpen: !!prequestion && !prequestion.answered,
    guessBusy, setGuessBusy, selfExplain, setSelfExplain, explainBusy, setExplainBusy,
    explainDraft, setExplainDraft, explainSaved, setExplainSaved, show, reset,
  };
}
