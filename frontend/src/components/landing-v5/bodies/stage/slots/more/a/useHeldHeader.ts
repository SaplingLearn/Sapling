'use client';

/**
 * Keeps a row's header where the visitor clicked it, then makes sure the
 * pane it opened can be seen.
 *
 * Opening a row closes the one that was open; if that one was above,
 * everything under it moves up by its pane's height, the clicked header
 * with it. `hold(i)` notes where header i is on screen as it is pressed;
 * when the panes have changed (`shown`), the page is scrolled by however far
 * it moved, in the same frame, so the header has not moved at all.
 *
 * A row opened low on the screen would then open below the fold. So if
 * less than SEEN of the new pane (or of the screen, for a pane taller than
 * it) is on screen, the page brings the row up until its header sits under
 * the fixed nav (the row's scroll-margin): smoothly, or at once under
 * reduced motion. Closing a row never scrolls.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

/** The share of the new pane that must be on screen to leave the page be. */
export const SEEN = 0.4;

/** How much of a box is on screen, as a share of what could be. */
export function seenShare(top: number, bottom: number, viewport: number): number {
  const could = Math.min(bottom - top, viewport);
  if (could <= 0) return 1;
  return Math.max(0, Math.min(bottom, viewport) - Math.max(top, 0)) / could;
}

function bringIntoView(header: HTMLElement) {
  const pane = document.getElementById(header.getAttribute('aria-controls') ?? '');
  if (!pane) return;
  const r = pane.getBoundingClientRect();
  if (seenShare(r.top, r.bottom, window.innerHeight) >= SEEN) return;
  const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  header.closest('li')?.scrollIntoView({ block: 'start', behavior: still ? 'instant' : 'smooth' });
}

export function useHeldHeader(headers: RefObject<(HTMLButtonElement | null)[]>, shown: number) {
  const held = useRef<{ i: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const at = held.current;
    held.current = null;
    const el = at && headers.current[at.i];
    if (!at || !el) return;
    const moved = el.getBoundingClientRect().top - at.top;
    if (Math.abs(moved) >= 1) window.scrollBy({ top: moved, behavior: 'instant' });
    if (shown === at.i) bringIntoView(el);
  }, [shown, headers]);

  return (i: number) => {
    const el = headers.current[i];
    if (el) held.current = { i, top: el.getBoundingClientRect().top };
  };
}
