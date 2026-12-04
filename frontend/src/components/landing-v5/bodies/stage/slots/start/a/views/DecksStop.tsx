'use client';

/**
 * Finals: MA 242's flashcard decks on the Monday finals start (flashcards/
 * home DeckGrid, on lib/landing/slots/start-a/shelf finalsDecks): the cards
 * due today, every card, then the two saved sets, the final review's exam
 * three days off. On a phone, the first two, two to a row (one under 380
 * px, where a deck's chips and legend no longer fit half the width). A
 * picture.
 */
import { DeckGrid } from '@/components/flashcards/home/Decks';
import { finalsDecks } from '@/lib/landing/slots/start-a/shelf';
import { cn } from '@/lib/cn';

const DECKS = finalsDecks();
const still = () => {};
const never = async () => false;

export function DecksStop({ compact }: { compact: boolean }) {
  return (
    <div
      className={cn(
        'flex h-full flex-col',
        // A deck's tick (for mixing sets) shows on a touch screen at rest; in a
        // picture it would look pressable and do nothing, so it is left out.
        '[&_input[type="checkbox"]]:hidden',
        compact ? 'p-4 pb-8 sm:p-6 [&>ul]:grid-cols-2 max-[379px]:[&>ul]:grid-cols-1 [&>ul>li:nth-child(n+3)]:hidden' : 'justify-center-safe px-[clamp(24px,_3vw,_48px)] pb-12 pt-8',
      )}
    >
      <DeckGrid
        decks={DECKS}
        ticked={[]}
        playing={null}
        busy={false}
        canBuild={false}
        onPlay={still}
        onOpen={still}
        onTick={still}
        onRename={never}
        onDelete={still}
        onBuild={still}
      />
    </div>
  );
}
