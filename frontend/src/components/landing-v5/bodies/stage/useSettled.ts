'use client';

/**
 * Whether the stage graph's picture is at rest (StageGraph's lane
 * `data-settled`, which the act's hand-off reads before it lands on the
 * graph): the last change the caller names (`key`: the camera's request,
 * the size, the colours) has had time to finish (its eased camera and the
 * presentation's 700 ms transitions; with `instant`, two frames), and
 * nothing in the drawing has moved for a moment (the layout's own ticks
 * and the camera write `transform`s). Never later than MAX_MS.
 */
import { useEffect, useState, type RefObject } from 'react';

const SETTLE_MS = 760;
const QUIET_MS = 150;
const MAX_MS = 3000;

/** [settled, name the current change]: call the second during render with
 *  a key that changes whenever the picture is asked to change. */
export function useSettled(lane: RefObject<HTMLElement | null>, instant: boolean): [boolean, (key: string) => void] {
  const [key, setKey] = useState('');
  const [settledFor, setSettledFor] = useState<string | null>(null);
  const name = (next: string) => {
    if (next !== key) setKey(next);
  };

  useEffect(() => {
    const el = lane.current;
    if (!el || !key) return;
    const from = performance.now();
    let moved = from;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = instant ? 32 : SETTLE_MS;
    const check = () => {
      const now = performance.now();
      if ((now - from >= wait && now - moved >= QUIET_MS) || now - from >= MAX_MS) {
        setSettledFor(key);
        return;
      }
      timer = setTimeout(check, Math.max(16, Math.min(wait - (now - from), QUIET_MS - (now - moved))));
    };
    const mo = new MutationObserver(() => {
      moved = performance.now();
    });
    mo.observe(el, { subtree: true, attributes: true, attributeFilter: ['transform'] });
    timer = setTimeout(check, instant ? 32 : Math.min(wait, QUIET_MS));
    return () => {
      mo.disconnect();
      clearTimeout(timer);
    };
  }, [lane, key, instant]);

  return [settledFor === key && key !== '', name];
}
