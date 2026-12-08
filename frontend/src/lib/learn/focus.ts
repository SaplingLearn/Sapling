/**
 * Keyboard focus after an action settles (spec §13 A135).
 *
 * A control that its own action disables or removes must hand focus on, so the
 * screen records where focus should go (`FocusAfter`) and this decides which
 * element that is and whether focus was in fact lost. Only a lost focus moves:
 * new content that took focus first — a posed check, the plan's heading, a
 * dialog — keeps it.
 *
 * Pure: the elements come from the caller, nothing here reads the document.
 */

import type { FocusAfter } from "./types";

/** The candidates a `FocusAfter` chooses between, in the caller's order. */
export interface FocusTargets {
  /** spec §13 A139: the reply box of a "why" prompt that replaced Continue. */
  selfExplain: HTMLElement | null;
  continueButton: HTMLElement | null;
  /** The open card's first answer control (`[data-answer-start]`), else the
   *  composer when the answer is written. */
  answer: HTMLElement | null;
  checkMe: HTMLElement | null;
  composer: HTMLElement | null;
  /** The composer, when the posed check's answer is typed there. */
  typed: HTMLElement | null;
}

/** Where focus belongs for `want`, or null when nothing is on screen to take it. */
export function focusTargetFor(want: FocusAfter, t: FocusTargets): HTMLElement | null {
  switch (want) {
    // spec §13 A139: a "why" prompt that replaced the Continue row takes it first
    case "answered":
      return t.selfExplain ?? t.continueButton ?? t.answer ?? t.checkMe;
    case "turn":
      return t.composer;
    // a posed written check: its box is the composer, once enabled (the worked
    // example a novice's check opens on holds it while it loads)
    case "check-me":
      return t.typed ?? t.checkMe;
    case "teaching":
      return t.composer;
    case "probe-answer":
      return t.answer;
  }
}

/**
 * Focus was lost: it sits on the page itself, or still on the control the
 * action disabled (or, after a written answer sent from it, the composer's own
 * refocus).
 */
export function focusWasLost(active: Element | null, want: FocusAfter, composer: Element | null): boolean {
  if (!active || active === active.ownerDocument.body) return true;
  if (active.matches(":disabled")) return true;
  return want === "answered" && active === composer;
}

/** The target cannot take focus yet: the screen has not settled, so wait. */
export function focusBlocked(target: HTMLElement): boolean {
  return target.matches(":disabled") || target.getAttribute("aria-disabled") === "true";
}
