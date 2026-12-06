"use client";
/**
 * The check-in (the loop's probe phase): the question on screen, the answer
 * being written, how many have been answered and the note a refused or
 * ungradable answer leaves. State only — `useLoopSync` owns /probe/next and
 * `useLoopAnswers` owns /probe/answer.
 */

import { useCallback, useState } from "react";
import type { Draft } from "@/components/learn/loopShared";
import type { LoopProbeItem } from "@/lib/api";
import { EMPTY_DRAFT } from "./messages";

export interface LoopProbeState {
  item: LoopProbeItem | null;
  setItem: (item: LoopProbeItem | null) => void;
  draft: Draft;
  setDraft: React.Dispatch<React.SetStateAction<Draft>>;
  note: string | null;
  setNote: (note: string | null) => void;
  count: number;
  setCount: React.Dispatch<React.SetStateAction<number>>;
  busy: boolean;
  setBusy: (busy: boolean) => void;
  /** A new question: the card is blank again. */
  pose: (item: LoopProbeItem) => void;
  reset: () => void;
}

export function useLoopProbe(): LoopProbeState {
  const [item, setItem] = useState<LoopProbeItem | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [note, setNote] = useState<string | null>(null);
  const [count, setCount] = useState(0);
  const [busy, setBusy] = useState(false);

  const pose = useCallback((next: LoopProbeItem) => {
    setItem(next);
    setDraft(EMPTY_DRAFT);
  }, []);

  const reset = useCallback(() => {
    setItem(null);
    setDraft(EMPTY_DRAFT);
    setNote(null);
    setCount(0);
    setBusy(false);
  }, []);

  return { item, setItem, draft, setDraft, note, setNote, count, setCount, busy, setBusy, pose, reset };
}
