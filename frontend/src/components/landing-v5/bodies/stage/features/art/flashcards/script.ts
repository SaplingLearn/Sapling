/**
 * The Flashcards card's recording (./FlashcardsRecording), as shots in time
 * (../recording/reel): what the sample student does on the app's
 * Flashcards page the Saturday before Exam 2.
 *
 * The home first: the page's top (the hero that asks what to practice), a
 * scroll down to "Your sets", and a press on the play button of "Due today"
 * (four cards). The review replaces the home at the page's top, as it does
 * in the app. Each card is shown, clicked over to its answer, and rated;
 * the strip above it and the tally take each rating's colour, and the next
 * card rises in. After the fourth, "Deck complete" says how it went.
 *
 * The pointer's moves are acts too (`aim:` a spot), so it is always where
 * the next click lands. Pure, so the timing is tested without a page.
 */
import { FLASHCARDS_RATINGS } from '@/lib/landing/features/flashcards';
import { reelOf, type Act, type Shot } from '../recording/reel';

export type Rating = (typeof FLASHCARDS_RATINGS)[number];

/** The places the pointer goes to. */
export type Spot = 'rest' | 'play' | 'card' | Rating;

/** What an act asks of the recording (its `call`). */
export type Step =
  | { kind: 'aim'; spot: Spot }
  /** The pointer presses the spot under it (a press shows before the click). */
  | { kind: 'press'; spot: Spot }
  /** The "Due today" deck's play button is clicked. */
  | { kind: 'play' }
  /** The card is clicked over. */
  | { kind: 'flip' }
  | { kind: 'rate'; rating: Rating };

/** A `call` name back into its step. */
export function stepOf(name: string): Step | null {
  const [kind, arg] = name.split(':');
  const spot = arg as Spot;
  switch (kind) {
    case 'aim':
      return { kind: 'aim', spot };
    case 'press':
      return { kind: 'press', spot };
    case 'play':
      return { kind: 'play' };
    case 'flip':
      return { kind: 'flip' };
    case 'rate':
      return FLASHCARDS_RATINGS.includes(arg as Rating) ? { kind: 'rate', rating: arg as Rating } : null;
    default:
      return null;
  }
}

/** The very top of the recorded page: a shot to it shows the header. */
export const TOP = '[data-rec-top]';
/** Where the review is seen from: the page's top, or, in a window too short
 *  to show the card and its ratings under the header, as far down as they
 *  need (placed by the recording once the review is up). */
export const REVIEW = '[data-rec-review]';
/** "Your sets" on the home. */
export const SETS = '[aria-label="Your sets"]';

/** One card: shown, clicked over, its answer read, rated. Seconds. */
export const CARD_HOLD = 2.2;

const cardActs = (rating: Rating): Act[] => [
  { at: 0.1, call: 'aim:card' },
  { at: 0.62, call: 'press:card' },
  { at: 0.72, call: 'flip' },
  { at: 1.25, call: `aim:${rating}` },
  { at: 1.82, call: `press:${rating}` },
  { at: 1.98, call: `rate:${rating}` },
];

export const SHOTS: readonly Shot[] = [
  // The home's top: the hero.
  { to: null, move: 0, hold: 1.1, acts: [{ at: 0.3, call: 'aim:rest' }] },
  // Down to the decks; "Due today" is played.
  {
    to: SETS,
    move: 0.9,
    hold: 1.5,
    acts: [
      { at: 0.15, call: 'aim:play' },
      { at: 1.12, call: 'press:play' },
      { at: 1.36, call: 'play' },
    ],
  },
  // The review (a cut, as the page changes in the app).
  { to: REVIEW, move: 0, hold: CARD_HOLD, acts: cardActs(FLASHCARDS_RATINGS[0]) },
  ...FLASHCARDS_RATINGS.slice(1).map((rating): Shot => ({ to: null, move: 0, hold: CARD_HOLD, acts: cardActs(rating) })),
  // Deck complete, seen from the page's top; the pointer goes to "Review
  // the 2 you missed".
  { to: TOP, move: 0.6, hold: 2, acts: [{ at: 0.1, call: 'aim:rest' }] },
];

export const REEL = reelOf(SHOTS);
