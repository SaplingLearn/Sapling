"use client";
/**
 * Which session the loop screen is on: its id (and the ref every late callback
 * reads it from), the read-only transcript shown instead of one, whether a
 * start or resume is under way, and the two ways a start can fail — a load
 * error with its own Try again, and the crisis-support card that answered
 * instead of opening a session (docs/safety/crisis-support.md).
 *
 * State only: `useLoopSessionFlow` is what starts, resumes and lists sessions.
 */

import { useCallback, useEffect, useState } from "react";
import type { ChatMsg } from "@/components/chat/ChatPanel";
import type { TutorSessionRow } from "@/components/learn/tutor/sessions";
import type { CrisisSupport } from "@/lib/crisisSupport";
import type { LoopCore } from "./useLoopCore";
import type { LoopLoadError } from "./types";

export interface ReadOnlySession {
  id: string;
  topic: string;
  messages: ChatMsg[];
}

/** A switch under way: the session it is bringing on screen until its
 *  conversation is here — `live` (it resumes) or a transcript (read-only) — and
 *  the row the student picked it from, which names it meanwhile (null when no
 *  row asked for it: a deep link, a re-sync). */
export interface ArrivingSession {
  id: string;
  live: boolean;
  row: TutorSessionRow | null;
}

export interface LoopSessionState {
  sessionId: string | null;
  setSessionId: (sid: string | null) => void;
  readOnly: ReadOnlySession | null;
  setReadOnly: (session: ReadOnlySession | null) => void;
  starting: boolean;
  setStarting: (on: boolean) => void;
  loadError: LoopLoadError | null;
  setLoadError: (where: LoopLoadError | null) => void;
  startCrisis: CrisisSupport | null;
  setStartCrisis: (support: CrisisSupport | null) => void;
  /** The session a switch is bringing on screen, until its messages are here. */
  arriving: ArrivingSession | null;
  setArriving: (session: ArrivingSession | null) => void;
  /** Take the session on screen (its id and the ref) in one step. */
  enter: (sid: string | null) => void;
  reset: () => void;
}

export function useLoopSession(core: LoopCore): LoopSessionState {
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [readOnly, setReadOnly] = useState<ReadOnlySession | null>(null);
  const [starting, setStarting] = useState(false);
  const [loadError, setLoadError] = useState<LoopLoadError | null>(null);
  const [startCrisis, setStartCrisis] = useState<CrisisSupport | null>(null);
  const [arriving, setArriving] = useState<ArrivingSession | null>(null);
  const { sessionRef } = core;

  useEffect(() => {
    sessionRef.current = sessionId;
  }, [sessionId, sessionRef]);

  const enter = useCallback((sid: string | null) => {
    setSessionId(sid);
    sessionRef.current = sid;
  }, [sessionRef]);

  const reset = useCallback(() => {
    setReadOnly(null);
    setStarting(false);
    setLoadError(null);
    setStartCrisis(null);
    setArriving(null);
  }, []);

  return {
    sessionId, setSessionId, readOnly, setReadOnly, starting, setStarting,
    loadError, setLoadError, startCrisis, setStartCrisis, arriving, setArriving, enter, reset,
  };
}
