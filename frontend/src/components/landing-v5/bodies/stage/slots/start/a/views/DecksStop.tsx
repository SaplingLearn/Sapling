'use client';

/**
 * Finals: MA 242's flashcard decks on the Monday finals start, under the
 * home's own "Your sets" head (flashcards/home DeckGrid, on lib/landing/
 * slots/start-a/shelf finalsDecks): every card, then the two saved sets, the
 * final review's exam three days off. No "due" deck: the app keeps no review
 * schedule. On a phone, the first two, one to a row (half a phone's width
 * cuts a deck's chips to "V..."). A picture: a deck's tick, its "..." menu
 * and its play button would look pressable and do nothing, so they are left
 * out.
 */
import { DeckGrid } from '@/components/flashcards/home/Decks';
import { finalsDecks } from '@/lib/landing/slots/start-a/shelf';
import h from '@/components/flashcards/home/home.module.css';
import { cn } from '@/lib/cn';

const DECKS = finalsDecks();
const still = () => {};
const never = async () => false;

export function DecksStop({ compact }: { compact: boolean }) {
  return (
    <div
      className={cn(
        'flex h-full flex-col',
        '[&_input[type="checkbox"]]:hidden [&_[aria-haspopup="menu"]]:hidden [&_button[aria-label^="Review"]]:invisible',
        compact ? 'p-4 pb-8 sm:p-6 [&>ul]:grid-cols-1 [&>ul>li:nth-child(n+3)]:hidden' : 'px-[clamp(24px,_3vw,_48px)] pt-3 [&>ul]:grid-cols-3',
      )}
    >
      {!compact && (
        <div className={h.setsHead}>
          <span className="label-micro">Your sets</span>
        </div>
      )}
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
