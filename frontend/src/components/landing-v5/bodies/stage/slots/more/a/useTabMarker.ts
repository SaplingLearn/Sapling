'use client';

/**
 * Where the tab row's marker stands: under the chosen tab, as wide as its
 * name. One bar travels along the row (transform only: a translate and a
 * scale of a fixed-width bar), so the choice is one object moving, not five
 * tabs each drawing their own. It is measured, not computed, because a
 * name's width follows the font; it re-measures when the row's size
 * changes (fonts arriving, the window resizing). Until the first measure it
 * is not drawn, so it never slides in from the left on arrival.
 *
 * On a phone the row scrolls sideways: the chosen tab is brought into the
 * row's view (the row only, never the page).
 */
import { useLayoutEffect, useState, type RefObject } from 'react';

export interface Marker {
  x: number;
  w: number;
}

function reveal(list: HTMLElement, tab: HTMLElement) {
  if (list.scrollWidth <= list.clientWidth) return;
  const left = tab.offsetLeft - 24;
  const right = tab.offsetLeft + tab.offsetWidth + 24 - list.clientWidth;
  if (list.scrollLeft > left) list.scrollTo({ left, behavior: 'smooth' });
  else if (list.scrollLeft < right) list.scrollTo({ left: right, behavior: 'smooth' });
}

export function useTabMarker(list: RefObject<HTMLElement | null>, active: number): Marker | null {
  const [marker, setMarker] = useState<Marker | null>(null);
  useLayoutEffect(() => {
    const el = list.current;
    if (!el) return;
    const measure = () => {
      const tab = el.querySelectorAll<HTMLElement>('[role="tab"]')[active];
      const name = tab?.querySelector<HTMLElement>('[data-part="name"]');
      if (!tab || !name) return;
      // The row is the names' offset parent (the tabs are not positioned).
      const x = name.offsetLeft;
      const w = name.offsetWidth;
      setMarker((m) => (m && m.x === x && m.w === w ? m : { x, w }));
    };
    measure();
    const tab = el.querySelectorAll<HTMLElement>('[role="tab"]')[active];
    if (tab) reveal(el, tab);
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [list, active]);
  return marker;
}
