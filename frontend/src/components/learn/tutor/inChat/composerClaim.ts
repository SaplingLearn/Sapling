// A quiz question in the chat whose answer is typed takes the conversation's
// composer for that answer, as a written check does (the owner's "normal
// composer where typing is the answer"). The quiz turn lives deep in the log;
// the composer is LoopLearn's. This is the one line between them: the open
// question claims the composer while it waits for its answer and lets it go
// when it is answered or leaves the screen; LoopLearn reads the claim.
//
// One question is open at a time, so one claim; a run may also hold a quiet
// claim of its own (`held`: the practice exam's "answer above", the composer
// off), which any question's claim outranks.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ComposerAnswer } from "@/components/chat/ComposerFrames";

/** The composer, as LoopLearn's `composerOf` describes it. */
export type ComposerClaim = {
  placeholder: string;
  send: (text: string) => void;
  off: boolean;
  draft?: (text: string) => void;
  max?: number;
  describedBy?: string;
  answer?: ComposerAnswer;
};

let claims: { owner: object; claim: ComposerClaim; held: boolean }[] = [];
let current: ComposerClaim | null = null;
const listeners = new Set<() => void>();
const emit = () => {
  // a question's claim before a held one; the newest of a kind
  const newest = (held: boolean) => [...claims].reverse().find((c) => c.held === held);
  current = (newest(false) ?? newest(true))?.claim ?? null;
  listeners.forEach((l) => l());
};

function subscribe(l: () => void) {
  listeners.add(l);
  return () => { listeners.delete(l); };
}
const snapshot = () => current;

/** The composer's claim, if a question in the log holds it. */
export function useComposerClaim(): ComposerClaim | null {
  return useSyncExternalStore(subscribe, snapshot, () => null);
}

/** What a question asks of the composer. Its callbacks are read when called,
 *  so a new function each render never re-publishes the claim. */
export type ClaimSpec = { placeholder: string; off: boolean; describedBy?: string; max?: number; label: string;
  send: (text: string) => void; draft?: (text: string) => void;
  /** A run's quiet hold (no question asks for the composer): outranked by any question's. */
  held?: boolean };

/** Hold the composer while `spec` is set; let it go when it is null or the caller leaves. */
export function useClaimComposer(spec: ClaimSpec | null) {
  const [owner] = useState(() => ({}));
  const calls = useRef(spec);
  useLayoutEffect(() => { calls.current = spec; });
  const active = spec !== null;
  const { placeholder = "", off = false, describedBy, max, label = "", held = false } = spec ?? {};
  useEffect(() => {
    if (!active) return;
    const claim: ComposerClaim = {
      placeholder, off, describedBy, max,
      send: (text) => calls.current?.send(text),
      draft: (text) => calls.current?.draft?.(text),
      ...(label ? { answer: { label, graded: true } } : {}),
    };
    claims = [...claims.filter((c) => c.owner !== owner), { owner, claim, held }];
    emit();
    return () => {
      claims = claims.filter((c) => c.owner !== owner);
      emit();
    };
  }, [active, owner, placeholder, off, describedBy, max, label, held]);
}

// A quiz or a practice exam running in the log is the turn in front of the
// student: the actions between checks ("Check me on …", "Explain it another
// way") wait until it is done. Same one line between the log and LoopLearn.
const openRuns = new Set<object>();
const runListeners = new Set<() => void>();
let anyRunOpen = false;
const emitRuns = () => {
  anyRunOpen = openRuns.size > 0;
  runListeners.forEach((l) => l());
};
function subscribeRuns(l: () => void) {
  runListeners.add(l);
  return () => { runListeners.delete(l); };
}
const runSnapshot = () => anyRunOpen;

/** Whether a quiz or exam in the log is still being answered. */
export function useAnyRunOpen(): boolean {
  return useSyncExternalStore(subscribeRuns, runSnapshot, () => false);
}

/** Mark this run open while `open` is true (and it is on screen). */
export function useRunOpen(open: boolean) {
  const [owner] = useState(() => ({}));
  useEffect(() => {
    if (!open) return;
    openRuns.add(owner);
    emitRuns();
    return () => {
      openRuns.delete(owner);
      emitRuns();
    };
  }, [open, owner]);
}
