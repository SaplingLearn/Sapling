'use client';

/**
 * Finals: MA 242's flashcards home on the Monday finals start, as the page
 * lays it out: its lead (flashcards/home Hero: "What do you want to study?"
 * and the course's three figures; its field, its "Sort it" and its example
 * prompts left out: they would look pressable in a picture, and the field's
 * placeholder is the app's generic CS example), then "Your sets" (flashcards/home DeckGrid, on lib/landing/slots/
 * start-a/shelf finalsDecks): every card, then the two saved sets, the
 * final review's exam three days off. No "due" deck: the app keeps no review
 * schedule. On a phone, no lead, and the first two decks, one to a row (half a phone's width
 * cuts a deck's chips to "V..."). A picture: a deck's tick, its "..." menu
 * and its play button would look pressable and do nothing, so they are left
 * out.
 */
import { DeckGrid } from '@/components/flashcards/home/Decks';
import { Hero } from '@/components/flashcards/home/Hero';
import { ToastProvider } from '@/components/ToastProvider';
import { finalsDecks } from '@/lib/landing/slots/start-a/shelf';
import { MA242 } from '@/lib/landing/slots/start-a/term';
import h from '@/components/flashcards/home/home.module.css';
import { cn } from '@/lib/cn';

const DECKS = finalsDecks();
const still = () => {};
const never = async () => false;
/** The home's figures: the cards and concepts of the course, the saved sets. */
const FIGURES = { cards: DECKS[0].cards, concepts: DECKS[0].names.length, sets: DECKS.length - 1 };

export function DecksStop({ compact }: { compact: boolean }) {
  return (
    <div
      className={cn(
        'flex h-full flex-col',
        '[&_input[type="checkbox"]]:hidden [&_[aria-haspopup="menu"]]:hidden [&_button[aria-label^="Review"]]:invisible',
        compact ? 'p-4 pb-8 sm:p-6 [&>ul]:grid-cols-1 [&>ul>li:nth-child(n+3)]:hidden' : 'px-[clamp(24px,_3vw,_48px)] pt-7 [&>ul]:grid-cols-3 [&>section_form]:hidden',
      )}
    >
      {!compact && (
        <>
          {/* The lead asks for toasts (a failed sort says so); none come here. */}
          <ToastProvider>
            <Hero courseId={MA242} columns={[]} canSort examples={[]} figures={FIGURES} onSorted={still} />
          </ToastProvider>
          <div className={cn(h.setsHead, 'mb-2 mt-2.5')}>
            <span className="label-micro">Your sets</span>
          </div>
        </>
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
