'use client';

/**
 * A crop that keeps one row in view: when the frame is too short to show the
 * row a pane is about (the grade page's Exam 2 prediction), the page inside
 * the frame glides up once, when the frame is half in view, as a student
 * scrolls to it. It never stops mid-block: it moves by exactly the height of
 * the block above the cut (`cut`, its foot: the grade page's masthead, down
 * to its rule), so the frame's top edge falls on a rule, not through a line
 * of text. A frame tall enough shows the page as laid out and never moves.
 * Under reduced motion the crop starts there, no glide. How far is measured,
 * not guessed, again whenever the frame or the page changes size.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { StageState } from '@/components/landing-v5/kit';

/** Room under the row, so its rule shows. */
const BELOW = 20;

export function useGlideTo(
  frame: RefObject<HTMLElement | null>,
  page: RefObject<HTMLElement | null>,
  row: (page: HTMLElement) => Element | null,
  cut: (page: HTMLElement) => Element | null,
  stage: StageState,
): { shift: number; glide: boolean } {
  const [shift, setShift] = useState(0);
  const [arrived, setArrived] = useState(false);
  const find = useRef({ row, cut });
  useEffect(() => {
    find.current = { row, cut };
  }, [row, cut]);

  useEffect(() => {
    const f = frame.current;
    const p = page.current;
    if (!f || !p || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const target = find.current.row(p);
      const above = find.current.cut(p);
      const top = p.getBoundingClientRect().top;
      const fits = !target || target.getBoundingClientRect().bottom - top + BELOW <= f.clientHeight;
      setShift(fits || !above ? 0 : Math.round(above.getBoundingClientRect().bottom - top));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(f);
    ro.observe(p);
    return () => ro.disconnect();
  }, [frame, page]);

  // Once there, it stays there: scrolling past and back does not replay it.
  if (!arrived && (stage === 'visible' || stage === 'static')) setArrived(true);

  return { shift: arrived ? shift : 0, glide: stage !== 'static' };
}
