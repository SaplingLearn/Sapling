"use client";

import React from "react";

import type { QuizV2Wager } from "@/lib/quizV2/types";

import { WAGERS } from "./SessionChrome";

/** True while the student is typing, so a letter shortcut must stand down. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === "INPUT" ||
    tag === "TEXTAREA" ||
    tag === "SELECT" ||
    el.isContentEditable === true
  );
}

/** An answer's own choices: Enter on one checks, as it does off any key. */
const CHOICE = '[role="radio"], [role="checkbox"], [role="option"]';

/**
 * The session's keyboard (§9.2).
 *
 * **Here, not in the types.** A type that handled Enter itself would fight
 * the one in the text box; a type that handled H would eat the letter in a
 * written answer. So the shortcuts live at this level and stand down
 * whenever the student is typing — Enter excepted, because it is the one
 * a student expects to work from inside the answer box.
 */
export function useQuizShortcuts({
  canCheck,
  canHint,
  canWager,
  onCheck,
  onHint,
  onKeys,
  onGuide,
  onEscape,
  onWager,
  onAdvance,
}: {
  /** The marked answer's way forward (Continue, or Try again), or null
   *  while the question is still being answered. */
  onAdvance: (() => void) | null;
  canCheck: boolean;
  canHint: boolean;
  /** The wager can still be set or changed: the main round, before Check,
   *  and before a hint has fixed it at "unsure" (the simulation's
   *  `mode !== "retry" && phase === "answer" && hints === 0`, :1001). */
  canWager: boolean;
  onCheck: () => void;
  onHint: () => void;
  /** `?`: the key card, open or shut. */
  onKeys: () => void;
  /** `G`: the study guide, open or shut. */
  onGuide: () => void;
  /** Escape: whatever is open over the question closes. */
  onEscape: () => void;
  onWager: (wager: QuizV2Wager) => void;
}) {
  // The listener lives in the effect rather than a `useCallback`: the
  // React Compiler owns memoization here, and a hand-written one it cannot
  // preserve is a lint error AND a second source of truth about when this
  // should be rebuilt.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      // Escape first, and from anywhere, a text box included (:995): a
      // student should never have to find the panel's own close button,
      // or put focus inside it, to get back to the question.
      if (event.key === "Escape") {
        onEscape();
        return;
      }
      const typing = isTyping(event.target);

      // Enter checks even while typing — it is the one shortcut a student
      // expects to work from inside the answer box. Shift+Enter stays a
      // newline, because a written answer needs paragraphs.
      if (event.key === "Enter" && !event.shiftKey) {
        // Enter pressed ON a key (Hint, Skip, the "?", Leave, Why?, a
        // drawer's close) is that key's own press, in either phase. The
        // simulation's handler takes Enter from every button (:997),
        // which leaves a keyboard student with a complete answer unable
        // to press anything but Check; this is the one place the port
        // does not copy it. Check and Continue are buttons too, and press
        // themselves. A CHOICE is the exception: Enter on the option that
        // has focus is how a keyboard student checks it.
        const on = event.target instanceof Element ? event.target.closest("button, a") : null;
        if (on && !on.matches(CHOICE)) return;
        if (onAdvance) {
          // Handoff §6.1: "in feedback, Enter = Continue / Try again".
          event.preventDefault();
          onAdvance();
          return;
        }
        if (canCheck) {
          event.preventDefault();
          onCheck();
        }
        return;
      }
      if (typing) return;

      if (event.key === "?") {
        event.preventDefault();
        onKeys();
        return;
      }
      if (event.key === "g" || event.key === "G") {
        event.preventDefault();
        onGuide();
        return;
      }
      if (event.key === "h" || event.key === "H") {
        if (canHint) {
          event.preventDefault();
          onHint();
        }
        return;
      }
      const digit = Number(event.key);
      if (canWager && digit >= 1 && digit <= WAGERS.length) {
        event.preventDefault();
        onWager(WAGERS[digit - 1].value);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canCheck, canHint, canWager, onCheck, onHint, onKeys, onGuide, onEscape, onWager, onAdvance]);
}
