'use client';

/**
 * The tour's flashcards (its own chunk): the app's own review
 * (flashcards/review/Review: the strip of one segment per card, the tally,
 * the card that turns over, forgot / hard / easy) on a sample MA 242 deck,
 * opened at card 3 of 8 with two cards rated (lib/landing/slots/more-b/
 * flashcards). Its store keeps nothing, and it does not listen for the
 * review's keys, so Space still scrolls the page.
 *
 * The frame is a picture (illustrative), so the review moves by itself, once,
 * when the frame is half in view: the card turns over to its answer, is
 * rated easy (its segment fills), and the next card turns over. Each beat
 * presses the review's own control, so the review does exactly what it does
 * for a student. Under reduced motion it holds the first card's question.
 */
import { useEffect, useRef } from 'react';
import { Review } from '@/components/flashcards/review/Review';
import type { StageState } from '@/components/landing-v5/kit';
import { KEEP_NOTHING, TOUR_DECK, TOUR_DECK_ACCENT, TOUR_REVIEW_START } from '@/lib/landing/slots/more-b/flashcards';

const still = () => {};

/** The beats, in ms from the frame being half in view. */
const BEATS = [
  { at: 900, press: 'card' },
  { at: 3000, press: 'easy' },
  { at: 4300, press: 'card' },
] as const;

/** The review's control for a beat: the card (it turns over on a click), or
 *  the easy rating (enabled once the answer shows). */
function control(root: HTMLElement, press: (typeof BEATS)[number]['press']): HTMLElement | null {
  if (press === 'easy') return root.querySelector<HTMLButtonElement>('button[data-kind="easy"]:not(:disabled)');
  const card = root.querySelector<HTMLElement>('[data-testid="flashcards-card"]');
  return card?.dataset.flipped === 'true' ? null : card;
}

export function Pane({ stage }: { stage: StageState }) {
  const ref = useRef<HTMLDivElement>(null);
  const played = useRef(false);

  useEffect(() => {
    const root = ref.current;
    if (stage !== 'visible' || played.current || !root) return;
    // Cut short (the frame left the window), it runs again on return: each
    // beat presses only what the review is ready for.
    const timers = BEATS.map(({ at, press }, i) =>
      window.setTimeout(() => {
        control(root, press)?.click();
        if (i === BEATS.length - 1) played.current = true;
      }, at),
    );
    return () => timers.forEach((t) => window.clearTimeout(t));
  }, [stage]);

  return (
    <div ref={ref} className="flex h-full flex-col items-center justify-center overflow-hidden bg-bg px-6 max-sm:justify-start max-sm:px-4">
      <Review
        deck={TOUR_DECK}
        accent={TOUR_DECK_ACCENT}
        fromHome={false}
        onRated={still}
        onDeleted={still}
        onAllSets={still}
        initial={TOUR_REVIEW_START}
        store={KEEP_NOTHING}
        keys={false}
      />
    </div>
  );
}
