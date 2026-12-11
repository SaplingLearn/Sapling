'use client';

/**
 * A row of cards that swipes sideways with the browser's own scroll snap.
 * Nothing here listens to the page's vertical scroll or holds it: a thumb
 * moving up and down scrolls the page as on any other section, and only a
 * sideways swipe moves the row. The hook reads which card is showing from
 * the row's scroll position, and moves the row to a card when the visitor
 * picks one (the progress bar, the course chips, the arrows).
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePrefersReducedMotion } from '@/lib/usePrefersReducedMotion';

/** The card a row scrolled `left` of `max` shows, cards `step` apart. The
 *  last card may never reach the snap line (the row runs out first), so the
 *  end of the row is the last card. */
export function cardAt(left: number, max: number, step: number, count: number): number {
  if (count <= 0 || step <= 0) return 0;
  if (left >= max - 2) return count - 1;
  return Math.max(0, Math.min(count - 1, Math.round(left / step)));
}

function stepOf(row: HTMLElement): number {
  const [a, b] = [row.children[0], row.children[1]] as (HTMLElement | undefined)[];
  if (!a) return 0;
  return b ? b.offsetLeft - a.offsetLeft : a.offsetWidth;
}

export function useSwipeDeck(count: number) {
  const rowRef = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState(0);
  const reduced = usePrefersReducedMotion();

  useEffect(() => {
    const row = rowRef.current;
    if (!row) return;
    let frame = 0;
    const read = () => {
      frame = 0;
      setActive(cardAt(row.scrollLeft, row.scrollWidth - row.clientWidth, stepOf(row), count));
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(read);
    };
    row.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      row.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(frame);
    };
  }, [count]);

  const goTo = useCallback(
    (i: number) => {
      const row = rowRef.current;
      const card = row?.children[i] as HTMLElement | undefined;
      const first = row?.children[0] as HTMLElement | undefined;
      if (!row || !card || !first) return;
      setActive(i);
      row.scrollTo({ left: card.offsetLeft - first.offsetLeft, behavior: reduced ? 'auto' : 'smooth' });
    },
    [reduced],
  );

  return { rowRef, active, goTo };
}

/** The row's classes: sideways scroll that snaps to each card, the first
 *  card on the page's margin and the next one peeking, no scrollbar, and
 *  no browser back-swipe when the row runs out. */
export const SWIPE_ROW =
  'relative flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain scroll-px-6 px-6 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest';

/** One card in the row: most of the screen, so the next card shows. */
export const SWIPE_CARD = 'w-[88%] max-w-[380px] shrink-0 snap-start';
