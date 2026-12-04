'use client';

/**
 * The flashcard crop (its own chunk): the review's own pieces
 * (flashcards/review/Review: the progress strip and the flip card), laid out
 * as the review lays them out, on a deck of Eigenvalues cards part-way
 * through (lib/landing/slots/more-c/study).
 *
 * The one crop you can use: the card turns over on a click, a tap, or Space
 * or Enter once it has focus, as the review's card does, so its own hint
 * ("Click or press Space to reveal") is true here. It is focusable and shows
 * a focus ring. Its motion of its own: the first time the crop is shown the
 * card turns over to its answer by itself, once, unless the visitor has
 * already turned it. Under reduced motion (stage `static`) it starts on its
 * answer, the end state, with no turn.
 */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { FlipCard, Progress } from '@/components/flashcards/review/Review';
import rv from '@/components/flashcards/review/review.module.css';
import { DECK, DECK_ACCENT, DECK_AT, DECK_RATINGS } from '@/lib/landing/slots/more-c/study';
import { cn } from '@/lib/cn';

/** How long the card waits, once shown, before it turns: the crop's own
 *  arrival (--dur-slower) and a beat to read the question. */
const TURN_AFTER_MS = 1800;

const still = () => {};

const ACCENT = { '--fc-accent': DECK_ACCENT } as CSSProperties;

const FOCUS = 'rounded-xl outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-brand-forest focus-visible:[outline-style:solid]';

/** The card's side: its end state under reduced motion; else the question,
 *  turned once by itself (`turn`) unless the visitor turned it first. */
function useCardSide(turn: boolean, reduced: boolean) {
  const [flipped, setFlipped] = useState(reduced);
  const touched = useRef(false);
  useEffect(() => {
    if (reduced && !touched.current) setFlipped(true);
  }, [reduced]);
  useEffect(() => {
    if (!turn || reduced || touched.current) return;
    const id = window.setTimeout(() => {
      if (touched.current) return;
      touched.current = true;
      setFlipped(true);
    }, TURN_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [turn, reduced]);
  const flip = () => {
    touched.current = true;
    setFlipped((f) => !f);
  };
  return { flipped, flip };
}

export function CardCrop({ turn, reduced, onFocus }: { turn: boolean; reduced: boolean; onFocus?: () => void }) {
  const { flipped, flip } = useCardSide(turn, reduced);
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== ' ' && e.key !== 'Enter') return;
    e.preventDefault();
    flip();
  };
  return (
    <div className="flex flex-1 flex-col bg-bg">
      <div className={cn(rv.stage, 'px-6 pb-6 pt-6 max-sm:px-4 max-sm:pb-4 max-sm:pt-4')} style={ACCENT} data-flipped={flipped}>
        <Progress deck={DECK} ratings={DECK_RATINGS} idx={DECK_AT} />
        <div
          role="button"
          tabIndex={0}
          aria-label={flipped ? `Answer: ${DECK[DECK_AT].back} Turn the card back over` : `Question: ${DECK[DECK_AT].front} Turn the card over`}
          onClick={flip}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
          className={cn('w-full max-w-[620px]', FOCUS)}
          data-testid="more-c-card"
        >
          <FlipCard flipped={flipped} onFlip={still} card={DECK[DECK_AT]} />
        </div>
      </div>
    </div>
  );
}
