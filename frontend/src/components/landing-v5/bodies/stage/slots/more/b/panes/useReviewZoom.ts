'use client';

/**
 * How large the flashcard review is drawn in the tour's frame. The review is
 * a 620 px column (flashcards/review: its card, strip and ratings); in a
 * frame twice as wide it would leave half the frame empty paper. On a wide
 * frame it is drawn larger with CSS zoom (laid out again, so its text stays
 * sharp), as far as the frame's height and 70% of its width allow, never
 * past 1.3 and never under 1. A phone's or a narrow frame is left at 1.
 */
import { useEffect, useState, type RefObject } from 'react';

/** The review's own size with the rows the picture leaves out gone: its
 *  column's width, and its padding (32 px over, 8 under), strip, card
 *  (320 px), gaps and ratings, measured at 1440 x 900. */
const REVIEW = { width: 620, height: 490 } as const;
/** Frames narrower than this keep the review at its own size. */
const WIDE = 900;
const MAX = 1.3;

export function zoomFor(width: number, height: number): number {
  if (width < WIDE) return 1;
  const fit = Math.min((width * 0.7) / REVIEW.width, (height - 32) / REVIEW.height, MAX);
  return Math.max(1, Math.floor(fit * 100) / 100);
}

export function useReviewZoom(frame: RefObject<HTMLElement | null>): number {
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    const el = frame.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setZoom(zoomFor(el.clientWidth, el.clientHeight)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [frame]);
  return zoom;
}
