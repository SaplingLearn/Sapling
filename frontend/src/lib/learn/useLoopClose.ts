"use client";
/**
 * The session's wrap-up: the close the server returns, the note a close that
 * cannot run yet leaves, and the "How was that session?" ask (PKG-14, U9).
 *
 * Feedback pacing (lib/feedbackPacing.ts): the session on screen is the one a
 * feedback prompt counts against, and its wrap-up is what the ask is about once
 * the student leaves /learn. Moving into another session drops that marker. The
 * row's topic is kept while it is listed: the close drops it from the picker in
 * the same render that shows the wrap-up, so the last listed topic is
 * remembered here.
 *
 * State only — `useLoopSessionFlow` owns POST /close.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import type { LoopCloseResponse } from "@/lib/api";
import { forgetEndedSession, noteLearningSession } from "@/lib/feedbackPacing";
import { claimWrapUpAsk, useWrapUpAsk, type WrapUpAsk } from "@/components/learn/WrapUpRating";

export interface LoopCloseInput {
  sessionId: string | null;
  /** The topic the picker lists for the session on screen, while it lists it. */
  listedTopic: string | null;
  courseName: string | undefined;
  /** A read-only transcript is not a session to pace feedback against. */
  readOnly: boolean;
}

export interface LoopCloseState {
  close: LoopCloseResponse | null;
  setClose: (close: LoopCloseResponse | null) => void;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  note: string | null;
  setNote: (note: string | null) => void;
  wrapUpAsk: WrapUpAsk | null;
  /** The wrap-up arrived: show it, and decide (once) whether it asks for a rating. */
  show: (sid: string, r: LoopCloseResponse) => void;
  reset: () => void;
}

export function useLoopClose({ sessionId, listedTopic, courseName, readOnly }: LoopCloseInput): LoopCloseState {
  const [close, setClose] = useState<LoopCloseResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [wrapUpAsk, setWrapUpAsk] = useWrapUpAsk(close);
  const lastListedTopic = useRef<{ sessionId: string; topic: string } | null>(null);

  useEffect(() => {
    if (sessionId && listedTopic) lastListedTopic.current = { sessionId, topic: listedTopic };
  }, [sessionId, listedTopic]);

  // The wrap-up asks "How was that session?" on its own screen (U9), so no
  // ended session is left for the shell to ask about after the student leaves.
  useEffect(() => {
    if (!sessionId || readOnly) return;
    noteLearningSession(sessionId);
    forgetEndedSession();
  }, [sessionId, readOnly]);

  const show = useCallback((sid: string, r: LoopCloseResponse) => {
    setClose(r);
    const listed = lastListedTopic.current;
    const topic = (listed?.sessionId === sid ? listed.topic : courseName) || undefined;
    setWrapUpAsk(claimWrapUpAsk(sid) ? { sessionId: sid, topic } : null);
  }, [courseName, setWrapUpAsk]);

  const reset = useCallback(() => {
    setClose(null);
    setBusy(false);
    setNote(null);
  }, []);

  return { close, setClose, busy, setBusy, note, setNote, wrapUpAsk, show, reset };
}
