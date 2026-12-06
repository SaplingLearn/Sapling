"use client";
/**
 * The loop screen's spine: the refs every concern checks before it writes.
 *
 * A response, a stream event or a snapshot may arrive after the screen has
 * moved on, so nothing is applied unconditionally. `gen` is the session
 * "generation" — bumped whenever the screen switches session — and `current(g)`
 * is the one question every handler asks before it touches state. `turnEpoch`
 * does the same for one turn, so a late recovery snapshot cannot undo a newer
 * one.
 */

import { useCallback, useEffect, useRef, type Dispatch, type RefObject } from "react";
import type { LoopPhase } from "@/lib/api";
import type { LoopUiEvent } from "./machine";
import type { FocusAfter } from "./types";

export interface LoopCore {
  /** The signed-in student ('' before the profile is in; every screen gates on it). */
  userId: string;
  /** Bumped whenever the screen switches session: a response for the previous
   *  one is dropped instead of landing on the new one. */
  gen: RefObject<number>;
  /** The session on screen, readable from a callback that was built earlier. */
  sessionRef: RefObject<string | null>;
  /** One turn's epoch: a late recovery snapshot cannot undo a newer turn. */
  turnEpoch: RefObject<number>;
  mounted: RefObject<boolean>;
  phaseRef: RefObject<LoopPhase>;
  streamAbortRef: RefObject<AbortController | null>;
  /** spec §13 A135: where keyboard focus goes once an action settles. */
  focusAfterRef: RefObject<FocusAfter | null>;
  /** The chat composer: a written answer's box, and the focus target of a turn. */
  composerRef: RefObject<HTMLTextAreaElement | null>;
  dispatch: Dispatch<LoopUiEvent>;
  /** `g` is still the live generation: this response may be applied. */
  current: (g: number) => boolean;
  /** A written answer's composer, held while a hint loads, takes focus back
   *  after (if lost). */
  holdComposerFocus: () => void;
}

export function useLoopCore(userId: string, dispatch: Dispatch<LoopUiEvent>, phase: LoopPhase): LoopCore {
  const gen = useRef(0);
  const sessionRef = useRef<string | null>(null);
  const turnEpoch = useRef(0);
  const mounted = useRef(true);
  const phaseRef = useRef<LoopPhase>("probe");
  const streamAbortRef = useRef<AbortController | null>(null);
  const focusAfterRef = useRef<FocusAfter | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const current = useCallback((g: number) => g === gen.current, []);
  const holdComposerFocus = useCallback(() => {
    focusAfterRef.current ??= "turn";
  }, []);

  return {
    userId, gen, sessionRef, turnEpoch, mounted, phaseRef, streamAbortRef, focusAfterRef,
    composerRef, dispatch, current, holdComposerFocus,
  };
}
