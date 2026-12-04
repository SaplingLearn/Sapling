'use client';

/**
 * The tour's Study page: the flashcard review the Study hub's Flashcards
 * button opens (flashcards/review/Review, the app's own: progress strip,
 * card, forgot / hard / easy) on the page's Eigenvalues deck (lib/landing/
 * slots/more-c/study), on its third card with the first two rated. It is
 * handed a store that keeps nothing and listens for no keys, and as a
 * picture nothing in it can be pressed. On a touch screen the review's key
 * hints are not drawn (they name keys a phone does not have); its Delete
 * card is never drawn (it would only drop a card from a sample deck).
 */
import { useEffect } from 'react';
import { Review, type ReviewStore } from '@/components/flashcards/review/Review';
import { DECK, DECK_ACCENT, DECK_AT, DECK_RATINGS } from '@/lib/landing/slots/more-c/study';
import { cn } from '@/lib/cn';

const KEEPS_NOTHING: ReviewStore = { rate: async () => undefined, remove: async () => undefined };
const still = () => {};
const AT = { idx: DECK_AT, ratings: DECK_RATINGS, round: null, done: false };

const NO_DEAD_ENDS =
  '[&_button[title^="Delete"]]:hidden [@media(pointer:coarse)]:[&_div:has(>button[title^="Delete"])>span]:hidden';

/** `onReady`: told once the page has mounted (the pane fades it in then). */
export function CardsPage({ onReady }: { onReady: () => void }) {
  useEffect(() => onReady(), [onReady]);
  return (
    <div inert aria-hidden className={cn('flex h-full flex-col justify-center bg-bg px-10 py-6 max-sm:justify-start max-sm:px-4 max-sm:pt-5', NO_DEAD_ENDS)}>
      <div className="mx-auto w-full max-w-[760px]">
        <Review
          deck={DECK}
          accent={DECK_ACCENT}
          fromHome={false}
          onRated={still}
          onDeleted={still}
          onAllSets={still}
          initial={AT}
          store={KEEPS_NOTHING}
          keys={false}
        />
      </div>
    </div>
  );
}
