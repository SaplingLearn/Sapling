'use client';

import { useLayoutEffect, type RefObject } from 'react';

const AGENDA = '[data-testid="calendar-agenda"]';

/**
 * Crops the calendar's Agenda the way a screenshot would be framed: a group
 * (This week, Next week, Later, Earlier) is shown only when its heading and
 * at least its first whole card fit inside the box; that group and every one
 * after it are hidden otherwise, so the frame never ends on a heading with
 * nothing under it or a heading cut through its letters. A shown group may
 * still run on past the edge, as a crop does. Re-measured on every resize of
 * the box or the agenda (fonts arriving, a view change).
 */
export function useFitAgenda(box: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    let agenda: Element | null = null;
    const fit = () => {
      agenda = el.querySelector(AGENDA);
      if (!agenda) return;
      const groups = Array.from(agenda.querySelectorAll<HTMLElement>(':scope > section'));
      for (const g of groups) g.style.removeProperty('display');
      const edge = el.getBoundingClientRect().bottom;
      let gone = false;
      for (const g of groups) {
        const first = g.querySelector('li') ?? g;
        gone ||= first.getBoundingClientRect().bottom > edge;
        if (gone) g.style.display = 'none';
      }
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    if (agenda) watch.observe(agenda);
    return () => watch.disconnect();
  }, [box]);
}
