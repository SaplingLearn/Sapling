'use client';

/**
 * Keeps a row's header where the visitor clicked it. Opening a row closes
 * the one that was open; if that one was above, everything under it moves
 * up by its pane's height, the clicked header with it. `hold(i)` notes
 * where header i is on screen as it is pressed; when the panes have changed
 * (`shown`), the page is scrolled by however far it moved, in the same
 * frame, so the header the visitor pressed has not moved at all. Nothing
 * else ever scrolls the page: a row opened low on the screen opens below
 * the fold, and the visitor scrolls to it.
 */
import { useLayoutEffect, useRef, type RefObject } from 'react';

export function useHeldHeader(headers: RefObject<(HTMLButtonElement | null)[]>, shown: number) {
  const held = useRef<{ i: number; top: number } | null>(null);

  useLayoutEffect(() => {
    const at = held.current;
    held.current = null;
    const el = at && headers.current[at.i];
    if (!at || !el) return;
    const moved = el.getBoundingClientRect().top - at.top;
    if (Math.abs(moved) >= 1) window.scrollBy({ top: moved, behavior: 'instant' });
  }, [shown, headers]);

  return (i: number) => {
    const el = headers.current[i];
    if (el) held.current = { i, top: el.getBoundingClientRect().top };
  };
}
