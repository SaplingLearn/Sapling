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
  wagerNeeded,
  onCheck,
  onHint,
  onHow,
  onGuide,
  onWager,
  onAdvance,
  question,
}: {
  /** The marked answer's way forward (Continue, or Try again), or null
   *  while the question is still being answered. */
  onAdvance: (() => void) | null;
  /** The question's own node: Enter from inside it still advances. */
  question: React.RefObject<HTMLDivElement | null>;
  canCheck: boolean;
  canHint: boolean;
  wagerNeeded: boolean;
  onCheck: () => void;
  onHint: () => void;
  onHow: () => void;
  onGuide: () => void;
  onWager: (wager: QuizV2Wager) => void;
}) {
  // The listener lives in the effect rather than a `useCallback`: the
  // React Compiler owns memoization here, and a hand-written one it cannot
  // preserve is a lint error AND a second source of truth about when this
  // should be rebuilt.
  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      const typing = isTyping(event.target);

      // Enter checks even while typing — it is the one shortcut a student
      // expects to work from inside the answer box. Shift+Enter stays a
      // newline, because a written answer needs paragraphs.
      if (event.key === "Enter" && !event.shiftKey) {
        if (onAdvance) {
          // Handoff §6.1: "in feedback, Enter = Continue / Try again".
          // Unless Enter is being pressed ON a key outside the question
          // (Why?, the drawer's close): that key gets its own press, and
          // the footer's Continue is a button that advances by itself.
          const on = event.target instanceof Element ? event.target.closest("button, a") : null;
          if (on && !question.current?.contains(on)) return;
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
        onHow();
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
      if (wagerNeeded && digit >= 1 && digit <= WAGERS.length) {
        event.preventDefault();
        onWager(WAGERS[digit - 1].value);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [canCheck, canHint, wagerNeeded, onCheck, onHint, onHow, onGuide, onWager, onAdvance, question]);
}
