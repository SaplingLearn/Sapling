'use client';

/**
 * A crop that follows one row: when the frame is too short to show the row
 * a pane is about (the grade page's Exam 2 prediction), the page inside the
 * frame glides up once, when the frame is half in view, until the row
 * stands at the frame's foot, as a student scrolls to it. A frame tall
 * enough shows it as laid out and never moves. Under reduced motion the crop
 * starts there, no glide. How far is measured, not guessed: the row's foot
 * against the page's top (both moved alike, so the glide does not change
 * it), again whenever the frame or the page changes size.
 */
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { StageState } from '@/components/landing-v5/kit';

/** Room under the row, so its rule shows. */
const BELOW = 20;

export function useGlideTo(
  frame: RefObject<HTMLElement | null>,
  page: RefObject<HTMLElement | null>,
  row: (page: HTMLElement) => Element | null,
  stage: StageState,
): { shift: number; glide: boolean } {
  const [shift, setShift] = useState(0);
  const [arrived, setArrived] = useState(false);
  const find = useRef(row);
  useEffect(() => {
    find.current = row;
  }, [row]);

  useEffect(() => {
    const f = frame.current;
    const p = page.current;
    if (!f || !p || typeof ResizeObserver === 'undefined') return;
    const measure = () => {
      const target = find.current(p);
      if (!target) return setShift(0);
      const foot = target.getBoundingClientRect().bottom - p.getBoundingClientRect().top;
      setShift(Math.max(0, Math.round(foot + BELOW - f.clientHeight)));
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
