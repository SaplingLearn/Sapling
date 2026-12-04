'use client';

/**
 * Where the index's marker stands: over the chosen row, as tall as it. One
 * paper block behind the list moves from row to row (its transform only;
 * the rows share the list's height, so its own height rarely changes), so
 * the choice is one object travelling, not five rows each fading their own
 * fill. It is measured, not computed, because a row's height follows its
 * line's wrapping; it re-measures when the list's size changes (fonts
 * arriving, the window resizing). Until the first measure it is not drawn,
 * so it never slides in from the top on arrival.
 */
import { useLayoutEffect, useState, type RefObject } from 'react';

export interface Mark {
  y: number;
  h: number;
}

export function useIndicator(list: RefObject<HTMLElement | null>, active: number): Mark | null {
  const [mark, setMark] = useState<Mark | null>(null);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const measure = () => {
      const row = el.querySelectorAll<HTMLElement>('[role="tab"]')[active];
      if (row) setMark((m) => (m && m.y === row.offsetTop && m.h === row.offsetHeight ? m : { y: row.offsetTop, h: row.offsetHeight }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [list, active]);
  return mark;
}
