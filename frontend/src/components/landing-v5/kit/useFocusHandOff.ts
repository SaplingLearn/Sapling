'use client';

/**
 * ProductFrame's keyboard stand-in: focusing it asks the frame to mount
 * (`onAsk`), brings the frame into view, and, once the frame holds a control
 * a keyboard can use (shown, enabled, not inert, in the tab order), moves
 * focus there. Until then the stand-in stays in the page and keeps focus;
 * leaving it (Tab on, or a click elsewhere) cancels the hand-off. A frame's
 * component can arrive late (its own chunk), so the frame is watched for up
 * to HAND_OFF_MS.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';

const HAND_OFF_MS = 4000;
const FOCUSABLE = 'a[href], button, input, select, textarea, summary, [tabindex]';

/** The first control in `root` a keyboard user can actually use. */
export function firstUsable(root: HTMLElement): HTMLElement | null {
  for (const el of root.querySelectorAll<HTMLElement>(FOCUSABLE)) {
    if (el.tabIndex < 0 || el.closest('[inert]') || el.matches(':disabled')) continue;
    if (!el.getClientRects().length || getComputedStyle(el).visibility === 'hidden') continue;
    return el;
  }
  return null;
}

export function useFocusHandOff(innerRef: RefObject<HTMLElement | null>, mounted: boolean, onAsk: () => void) {
  const ref = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const inner = innerRef.current;
    if (!pending || !mounted || !inner) return;
    // Focus leaving the stand-in ends the hand-off (its blur).
    const tryHandOff = () => {
      const target = firstUsable(inner);
      if (!target || document.activeElement !== ref.current) return false;
      target.focus();
      return true;
    };
    if (tryHandOff()) return;
    const mo = new MutationObserver(() => {
      if (tryHandOff()) mo.disconnect();
    });
    mo.observe(inner, { childList: true, subtree: true, attributes: true });
    // Gives up quietly: focus stays on the stand-in, which keeps its place.
    const timer = setTimeout(() => mo.disconnect(), HAND_OFF_MS);
    return () => {
      clearTimeout(timer);
      mo.disconnect();
    };
  }, [pending, mounted, innerRef]);

  const onStandInFocus = () => {
    onAsk();
    setPending(true);
    ref.current?.scrollIntoView({ block: 'center' });
  };
  const onStandInBlur = () => setPending(false);

  return { standInRef: ref, pending, onStandInFocus, onStandInBlur };
}
