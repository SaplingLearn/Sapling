import { useSyncExternalStore } from "react";

/**
 * The part of the page an on-screen keyboard leaves visible.
 *
 * On iOS the keyboard shrinks only the visual viewport: a `fixed inset-0`
 * overlay keeps the full layout height, so a field low in it ends up behind
 * the keyboard, and with the page's scroll locked nothing can bring it back
 * (Safari then shows the field in its floating bar instead). An overlay that
 * sizes itself to `height` and moves to `top` stays inside what is visible.
 *
 * `keyboard` is true when the visible height, zoom undone, is well short of
 * the window's (more than KEYBOARD_MIN px): a toolbar takes less, and a pinch
 * zoom shrinks `height` only by its `scale`, which is multiplied back out.
 * `height` and `top` stay the real visible geometry, zoom or not.
 * With no `visualViewport` (older browsers, jsdom) nothing is reported.
 */
export interface KeyboardViewport {
  keyboard: boolean;
  height: number;
  top: number;
}

/** Less than this off the window's height is a toolbar, not a keyboard. */
export const KEYBOARD_MIN = 120;

const NONE: KeyboardViewport = { keyboard: false, height: 0, top: 0 };

// The last snapshot, so an unchanged viewport returns the same object
// (useSyncExternalStore re-renders on a new one).
let last: KeyboardViewport = NONE;

function read(): KeyboardViewport {
  const vv = window.visualViewport;
  const keyboard = !!vv && window.innerHeight - vv.height * (vv.scale || 1) > KEYBOARD_MIN;
  const next = keyboard && vv ? { keyboard, height: vv.height, top: vv.offsetTop } : NONE;
  if (next.keyboard !== last.keyboard || next.height !== last.height || next.top !== last.top) last = next;
  return last;
}

function subscribe(changed: () => void) {
  const vv = window.visualViewport;
  if (!vv) return () => {};
  vv.addEventListener("resize", changed);
  vv.addEventListener("scroll", changed);
  return () => {
    vv.removeEventListener("resize", changed);
    vv.removeEventListener("scroll", changed);
  };
}

const serverRead = () => NONE;

export function useKeyboardViewport(): KeyboardViewport {
  return useSyncExternalStore(subscribe, read, serverRead);
}
