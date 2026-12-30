"use client";
/**
 * How much of Clov shows. It is over the student's page, so it makes room by
 * itself: typing in the page, or scrolling it, leaves only the latest answer.
 */
import React from "react";

import { useLatest } from "@/lib/notes/useLatest";

/** `rest`: the button only. `peek`: with the latest answer, cut short. */
export type ClovMode = "rest" | "open" | "peek";

/** A scroll this soon after the wheel, a key or a press is the student's. */
const BY_HAND_MS = 500;

export function useClovMode({ rootRef, drafting, holds, says }: {
  /** Clov itself: what is done in it is not done in the page. */
  rootRef: React.RefObject<HTMLElement | null>;
  /** The student has not sent what they typed. */
  drafting: boolean;
  /** It must stay as it is: a support card is showing. */
  holds: boolean;
  /** There is an answer to leave showing. */
  says: boolean;
}) {
  const [mode, setMode] = React.useState<ClovMode>("rest");
  const latest = useLatest({ mode, drafting, holds, says });

  /** Make room. */
  const fade = React.useCallback(() => {
    if (latest.current.mode !== "open" || latest.current.holds) return;
    setMode(latest.current.says ? "peek" : "rest");
  }, [latest]);

  React.useEffect(() => {
    if (mode !== "open") return;
    let byHand = -Infinity;
    const outside = (e: Event) => !rootRef.current?.contains(e.target as Node);
    const onHand = (e: Event) => { if (outside(e)) byHand = performance.now(); };
    const onInput = (e: Event) => { if (outside(e)) fade(); };
    const onScroll = (e: Event) => {
      // Someone who has begun a question may be reading on to finish it.
      if (outside(e) && !latest.current.drafting && performance.now() - byHand < BY_HAND_MS) fade();
    };
    const hands = ["wheel", "touchmove", "pointerdown", "pointermove", "keydown"] as const;
    const how = { capture: true, passive: true };
    for (const type of hands) document.addEventListener(type, onHand, how);
    document.addEventListener("input", onInput, how);
    document.addEventListener("scroll", onScroll, how);
    return () => {
      for (const type of hands) document.removeEventListener(type, onHand, how);
      document.removeEventListener("input", onInput, how);
      document.removeEventListener("scroll", onScroll, how);
    };
  }, [mode, rootRef, fade, latest]);

  return { mode, setMode, fade };
}

/** Alt+C, by its place on the keyboard: with Alt a Mac types a symbol. */
export function useClovKey(run: () => void): void {
  const latest = useLatest(run);
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "KeyC" || !e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.repeat) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [latest]);
}
