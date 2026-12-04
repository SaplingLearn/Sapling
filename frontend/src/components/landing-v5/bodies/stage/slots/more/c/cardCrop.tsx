'use client';

/**
 * The flashcard crop (its own chunk): the review's own pieces
 * (flashcards/review/Review: the progress strip and the flip card), laid out
 * as the review lays them out, on a deck of Eigenvalues cards part-way
 * through (lib/landing/slots/more-c/study). The section's one motion of its
 * own: the first time the crop is shown, the card turns over to its answer
 * with the review's own 3D flip, once. Under reduced motion it stays on its
 * question.
 */
import { useEffect, useState, type CSSProperties } from 'react';
import { FlipCard, Progress } from '@/components/flashcards/review/Review';
import rv from '@/components/flashcards/review/review.module.css';
import { DECK, DECK_ACCENT, DECK_AT, DECK_RATINGS } from '@/lib/landing/slots/more-c/study';
import { cn } from '@/lib/cn';

/** How long the card waits, once shown, before it turns: the crop's own
 *  arrival (--dur-slower) and a beat to read the question. */
const TURN_AFTER_MS = 1800;

const still = () => {};

const ACCENT = { '--fc-accent': DECK_ACCENT } as CSSProperties;

export function CardCrop({ turn }: { turn: boolean }) {
  const [flipped, setFlipped] = useState(false);
  useEffect(() => {
    if (!turn || flipped) return;
    const id = window.setTimeout(() => setFlipped(true), TURN_AFTER_MS);
    return () => window.clearTimeout(id);
  }, [turn, flipped]);
  return (
    <div className="flex flex-1 flex-col bg-bg">
      <div className={cn(rv.stage, 'px-6 pb-6 pt-6 max-sm:px-4 max-sm:pb-4 max-sm:pt-4')} style={ACCENT} data-flipped={flipped}>
        <Progress deck={DECK} ratings={DECK_RATINGS} idx={DECK_AT} />
        <FlipCard flipped={flipped} onFlip={still} card={DECK[DECK_AT]} />
      </div>
    </div>
  );
}
