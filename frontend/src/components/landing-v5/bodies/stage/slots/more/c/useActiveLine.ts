'use client';

/**
 * Which line is the active one: the line whose block holds the middle of the
 * window. The blocks stand edge to edge, so that is the last block whose top
 * is at or above the middle; before the first reaches it the first is
 * active, and after the last has passed it the last stays active.
 *
 * The answer only changes when a block's edge crosses the middle, so one
 * IntersectionObserver whose root is the window's middle line (a 0 px band:
 * rootMargin -50% top and bottom) says when to look again; then the blocks'
 * positions decide. Asking the positions, not trusting which entry fired,
 * keeps it right after a jump (Home, End, a link) or a layout shift above
 * the section. Native scroll only: no scroll listener, nothing pinned.
 *
 * `bringIn(i)` scrolls block `i` to the window's middle (smoothly, unless
 * reduced motion is asked for), so it becomes the active one: what a crop
 * that takes keyboard focus while its line is not the active one calls.
 */
import { useCallback, useEffect, useRef, useState } from 'react';

export function useActiveLine(count: number) {
  const [active, setActive] = useState(0);
  const blocks = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const els = blocks.current.slice(0, count).filter((el): el is HTMLElement => el !== null);
    const pick = () => {
      const middle = window.innerHeight / 2;
      let next = 0;
      els.forEach((el, i) => {
        if (el.getBoundingClientRect().top <= middle) next = i;
      });
      setActive(next);
    };
    const io = new IntersectionObserver(pick, { rootMargin: '-50% 0px -50% 0px' });
    for (const el of els) io.observe(el);
    return () => io.disconnect();
  }, [count]);

  /** The ref for block `i`. */
  const block = useCallback(
    (i: number) => (el: HTMLElement | null) => {
      blocks.current[i] = el;
    },
    [],
  );

  /** Bring block `i` to the window's middle, if it is not the active one. */
  const bringIn = useCallback(
    (i: number) => {
      const el = blocks.current[i];
      if (!el || i === active) return;
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      el.scrollIntoView({ block: 'center', behavior: still ? 'auto' : 'smooth' });
    },
    [active],
  );

  return { active, block, bringIn };
}
