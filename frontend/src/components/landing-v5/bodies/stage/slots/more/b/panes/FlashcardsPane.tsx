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
 * rated easy (its segment fills), and the review moves on to card 4's
 * question, where it rests. Each beat presses the review's own control, so
 * the review does exactly what it does for a student. Under reduced motion
 * it shows card 3 turned over at once (the review's own flip has no motion
 * then), ready to be rated.
 *
 * What a picture cannot use is left out, by the pieces' own markup (HIDE):
 * the keyboard hint and Delete card under the ratings, and the card's
 * "Click or press Space to reveal". On a wide frame the review is shown
 * larger (./useReviewZoom), so it fills the frame as it fills the app's page.
 */
import { useEffect, useRef } from 'react';
import { cn } from '@/lib/cn';
import { Review } from '@/components/flashcards/review/Review';
import type { StageState } from '@/components/landing-v5/kit';
import { useReviewZoom } from './useReviewZoom';
import { KEEP_NOTHING, TOUR_DECK, TOUR_DECK_ACCENT, TOUR_REVIEW_START } from '@/lib/landing/slots/more-b/flashcards';

const still = () => {};

/** The beats, in ms from the frame being half in view. */
const BEATS = [
  { at: 900, press: 'card' },
  { at: 3000, press: 'easy' },
] as const;

/** Left out of the picture: the row under the ratings (the keys and Delete
 *  card: the only parent of the "Delete this card" button) and the card's
 *  reveal hint (the only block after the face's text). */
const HIDE = '[&_:has(>button[title^="Delete"])]:hidden [&_[data-testid="flashcards-card"]_.h-serif+div]:hidden';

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
  const zoom = useReviewZoom(ref);

  // Reduced motion: card 3 turned over at once, ready to be rated. After the
  // review's own mount (it turns the card face up when it opens).
  useEffect(() => {
    const root = ref.current;
    if (stage !== 'static' || played.current || !root) return;
    const t = window.setTimeout(() => {
      control(root, 'card')?.click();
      played.current = true;
    }, 60);
    return () => window.clearTimeout(t);
  }, [stage]);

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
    <div ref={ref} className={cn('flex h-full flex-col items-center justify-center overflow-hidden bg-bg px-6 max-sm:justify-start max-sm:px-4', HIDE)}>
      <div className="flex w-full justify-center" style={{ zoom }}>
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
    </div>
  );
}
