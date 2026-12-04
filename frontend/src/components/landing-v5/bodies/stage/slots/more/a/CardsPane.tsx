'use client';

/**
 * The flashcards pane (its own chunk): the app's review (flashcards/review/
 * Review), flip card, forgot / hard / easy and all, on the sample deck
 * (lib/landing/slots/more-a/cards) in MA 242's colour. It is handed a store
 * that keeps nothing, so a rating moves the review on and saves no
 * schedule, and a deleted card leaves this deck only.
 *
 * The review listens for its keys (Space flips, 1 / 2 / 3 rate, the arrows
 * step) on the window; here it listens only while focus is inside the pane
 * (`keys`), so the page's own keys (the index's arrows, Space to scroll)
 * stay the page's everywhere else.
 */
import { useCallback, useState } from 'react';
import type { Card } from '@/components/flashcards/home/flashcardsModel';
import { Review, type ReviewStore } from '@/components/flashcards/review/Review';
import { SAMPLE_DECK } from '@/lib/landing/slots/more-a/cards';
import { THREAD_COURSE_COLOR } from '@/lib/landing/thread';
import { cn } from '@/lib/cn';

/** Delete card would only drop a card from this sample deck, so it is not
 *  drawn; and on a touch screen the review's key hints ("Space or ↑ ↓ to
 *  flip …") and the card's "Click or press Space to reveal" (the front
 *  face's last line) and the 1 / 2 / 3 key on each rating name a mouse and
 *  keys the visitor does not have: the card still turns over at a tap. */
const NO_DEAD_ENDS = cn(
  '[&_button[title^="Delete"]]:hidden [@media(pointer:coarse)]:[&_div:has(>button[title^="Delete"])>span]:hidden',
  '[@media(pointer:coarse)]:[&_[data-testid="flashcards-card"]>div:first-child>div:last-child]:hidden',
  '[@media(pointer:coarse)]:[&_button[data-kind]>span.mono]:hidden',
);

const KEEPS_NOTHING: ReviewStore = { rate: async () => undefined, remove: async () => undefined };
const still = () => {};

export function CardsPane({ keys, phone = false }: { keys: boolean; phone?: boolean }) {
  const [deck, setDeck] = useState<Card[]>(() => [...SAMPLE_DECK]);
  const onDeleted = useCallback((id: string) => setDeck((d) => d.filter((c) => c.id !== id)), []);
  // A deck emptied by deletes offers "Back to all sets": here, the deck again.
  const restore = useCallback(() => setDeck([...SAMPLE_DECK]), []);
  return (
    <div className={cn('flex flex-col', NO_DEAD_ENDS, phone ? 'px-4 pb-4 pt-2' : 'mx-auto w-full max-w-[760px] px-10 pb-6 pt-2')}>
      <Review
        deck={deck}
        accent={THREAD_COURSE_COLOR}
        fromHome={false}
        onRated={still}
        onDeleted={onDeleted}
        onAllSets={restore}
        store={KEEPS_NOTHING}
        keys={keys}
      />
    </div>
  );
}
