/** A modal dialog (the AI notice, the crisis-support card, the phone's tutor
 *  drawer) owns focus while it is open: nothing on the screen behind it may
 *  take it (spec §13 A135). */
export const modalOpen = (): boolean =>
  typeof document !== "undefined" && document.querySelector('[aria-modal="true"]') !== null;

/** The conversation a check-in, a plan or a turn arrives in (LoopLearn's
 *  `loop-messages`: the log and its composer). */
const CONVERSATION = "[data-conversation]";

/** Whether `el`, arriving, may take focus (spec §13 A135): no modal holds it,
 *  and the student's focus is not on a live control outside the conversation
 *  `el` arrives in. Focus on the page, on a control that is gone or disabled,
 *  or in the conversation `el` replaces is free; focus the student moved
 *  beside it (the artifacts panel's resize handle, the session bar) stays where
 *  it is, or a session landing a moment later takes the keys out of their
 *  hands. */
export function mayTakeFocus(el: HTMLElement): boolean {
  if (modalOpen()) return false;
  const active = document.activeElement;
  if (!active || active === document.body || !active.isConnected || active.matches(":disabled")) return true;
  const conversation = el.closest(CONVERSATION);
  return !conversation || conversation.contains(active);
}
