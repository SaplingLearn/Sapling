"use client";
/**
 * Answering a posed check: the draft on the card, the hint on it, the status
 * line between checks, and the grade — including the saved one a submission
 * that did not settle leaves behind (`pendingGrade`) and the verdict the last
 * graded check filed (wireframe T9).
 *
 * `invalidateHint` is the one way an earned-but-unspent hint grant is dropped:
 * the server raised the rung and charged it, so a stale grant must never be
 * spent on a newer item.
 *
 * State only — `useLoopChecks` owns /check/next, /hint and /check/answer.
 */

import { useCallback, useRef, useState } from "react";
import type { Draft, HintView } from "@/components/learn/loopShared";
import type { LoopPendingGrade } from "@/lib/api";
import { useHypercorrectionDwell, type DwellArm } from "@/lib/hypercorrectionDwell";
import { EMPTY_DRAFT } from "./messages";
import type { VerdictView } from "./types";

/** A hint rung the gate granted and the text request has not spent yet. */
export interface HintGrant {
  sessionId: string;
  questionHash: string;
  rung: number;
}

export interface LoopAttemptState {
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  hint: HintView;
  setHint: (hint: HintView) => void;
  hintBusy: boolean;
  setHintBusy: (busy: boolean) => void;
  hintRetry: boolean;
  setHintRetry: (retry: boolean) => void;
  note: string | null;
  setNote: (note: string | null) => void;
  checkBusy: boolean;
  setCheckBusy: (busy: boolean) => void;
  /** A chat's quick check is being skipped. */
  skipBusy: boolean;
  setSkipBusy: (busy: boolean) => void;
  feedbackPending: boolean;
  setFeedbackPending: (pending: boolean) => void;
  pendingGrade: LoopPendingGrade | null;
  setPendingGrade: (grade: LoopPendingGrade | null) => void;
  verdict: VerdictView | null;
  setVerdict: (verdict: VerdictView | null) => void;
  /** W2.5: ms Continue / probe Next holds after high-confidence wrong (server-scaled). */
  setDwellMs: (ms: DwellArm) => void;
  hypercorrectionHold: boolean;
  /** Bumped per hint request: a late one may not write. */
  hintEpoch: React.RefObject<number>;
  earnedHint: React.RefObject<HintGrant | null>;
  /** `${questionHash}:${text}` the server counted as an attempt (K32). */
  countedAttempt: React.RefObject<string | null>;
  invalidateHint: () => void;
  /** The item was graded, or closed: the box is free and the card is clean. */
  clearPose: () => void;
  reset: () => void;
}

export function useLoopAttempt(): LoopAttemptState {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState<HintView>(null);
  const [hintBusy, setHintBusy] = useState(false);
  const [hintRetry, setHintRetry] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [checkBusy, setCheckBusy] = useState(false);
  const [skipBusy, setSkipBusy] = useState(false);
  const [feedbackPending, setFeedbackPending] = useState(false);
  const [pendingGrade, setPendingGrade] = useState<LoopPendingGrade | null>(null);
  const [verdict, setVerdict] = useState<VerdictView | null>(null);
  const [dwellMs, setDwellMs] = useState<DwellArm>(null);
  const hypercorrectionHold = useHypercorrectionDwell(dwellMs);
  const hintEpoch = useRef(0);
  const earnedHint = useRef<HintGrant | null>(null);
  const countedAttempt = useRef<string | null>(null);

  const invalidateHint = useCallback(() => {
    ++hintEpoch.current;
    earnedHint.current = null;
    setHintRetry(false);
    setHintBusy(false);
  }, []);

  const clearPose = useCallback(() => {
    setDraft(EMPTY_DRAFT);
    setHint(null);
  }, []);

  const reset = useCallback(() => {
    setDraft(EMPTY_DRAFT);
    setBusy(false);
    setHint(null);
    setHintBusy(false);
    setNote(null);
    setCheckBusy(false);
    setFeedbackPending(false);
    setPendingGrade(null);
    setVerdict(null);
    countedAttempt.current = null;
  }, []);

  return {
    draft, setDraft, busy, setBusy, hint, setHint, hintBusy, setHintBusy, hintRetry, setHintRetry,
    note, setNote, checkBusy, setCheckBusy, skipBusy, setSkipBusy, feedbackPending, setFeedbackPending,
    pendingGrade, setPendingGrade, verdict, setVerdict, setDwellMs, hypercorrectionHold,
    hintEpoch, earnedHint, countedAttempt, invalidateHint, clearPose, reset,
  };
}
