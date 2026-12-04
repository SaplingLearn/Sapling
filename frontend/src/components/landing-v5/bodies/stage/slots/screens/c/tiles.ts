/**
 * The rail's tiles, in order (variant c of the screens slot). Each is one
 * page of the app reduced to its one telling detail, at the app's own size:
 * a wide tile (696 px) holds a piece of a page that runs off its edge, a
 * narrow one (372 px) a single component in the middle. Wide and narrow
 * alternate, so the row never reads as an inventory of equal cards.
 *
 * Every caption is a bold lead-in (the page) and what it does for the
 * student, true of the app as it is.
 */

export type TileKey = 'calendar' | 'study' | 'library' | 'flashcards' | 'grades';

export interface TileSpec {
  key: TileKey;
  size: 'wide' | 'narrow';
  /** The caption's bold lead-in: the page's name. */
  lead: string;
  /** The rest of the caption: one short sentence. */
  line: string;
  /** The picture's accessible name. */
  name: string;
  /** One sentence for a reader who cannot see the picture. */
  summary: string;
  /** `bleed`: a piece of a page, from the top left, running off the tile's
   *  right and bottom edges. `centre`: one component alone in the middle. */
  layout: 'bleed' | 'centre';
  /** The frame's box on the tile, per breakpoint. */
  place: string;
  /** The frame's surface: none (the piece is a card or a panel of its own)
   *  or the app's paper, for a piece that lies on the page in the app. */
  frame: string;
  /** Classes for the box the piece fills (padding). */
  inner?: string;
}

/** A piece with no surface of its own: it lies on the tile's ground. */
const BARE = 'rounded-none border-0 bg-transparent shadow-none';
/** A piece that sits on the page's paper in the app: a window of it. */
const PAPER = 'rounded-lg border-border bg-bg-panel shadow-none';

export const TILES: readonly TileSpec[] = [
  {
    key: 'calendar',
    size: 'wide',
    lead: 'Calendar.',
    line: 'Every exam and deadline from your syllabi, dated.',
    name: 'Calendar, month view',
    summary:
      'March in the calendar’s month view: an MA 242 problem set on Wednesday the 3rd, a CS 112 lab on Friday the 5th, MA 242’s Exam 2 on Tuesday the 9th, then a CS 112 problem set and a STAT 101 quiz.',
    layout: 'bleed',
    place: 'absolute left-5 top-5 h-[560px] w-[640px] sm:left-10 sm:top-10 sm:w-[880px]',
    frame: BARE,
  },
  {
    key: 'study',
    size: 'narrow',
    lead: 'Study.',
    line: 'How ready you are for the next exam, concept by concept.',
    name: 'Study, readiness for Exam 2',
    summary:
      'The study hub’s readiness for MA 242’s Exam 2: a percentage, this week’s change, and a square for each of the five concepts on the exam in its mastery colour.',
    layout: 'centre',
    place: 'relative w-[calc(100%_-_16px)] sm:w-[316px]',
    frame: PAPER,
    // A chip is one line: on a phone the figure's column is narrow.
    inner: 'p-3 sm:p-6 [&_.chip]:whitespace-nowrap',
  },
  {
    key: 'library',
    size: 'wide',
    lead: 'Library.',
    line: 'Every file you upload is read, summarized and sorted by type.',
    name: 'Library, MA 242’s files',
    summary:
      'Six of MA 242’s files as cards, each with a miniature first page: its title, the first lines of its summary and the first concept found in it, then its course, type and page count.',
    layout: 'bleed',
    place: 'absolute left-5 top-5 h-[560px] w-[704px] sm:left-10 sm:top-10',
    frame: BARE,
  },
  {
    key: 'flashcards',
    size: 'narrow',
    lead: 'Flashcards.',
    line: 'Sets made for an exam. Cards come back when they’re due.',
    name: 'Flashcards, the Exam 2 set',
    summary:
      'A flashcard set named Exam 2 review: five concepts, 22 cards, 7 due, how many of its concepts are mastered, learning or struggling, and Exam 2 in three days.',
    layout: 'centre',
    place: 'relative w-[248px]',
    frame: BARE,
    inner: 'pb-3',
  },
  {
    key: 'grades',
    size: 'wide',
    lead: 'Grades.',
    line: 'Where you stand, and what the rest of the course needs.',
    name: 'Grades, MA 242',
    summary:
      'MA 242’s grade: 87.3 percent, a B plus, 6 of 13 assignments graded; on a wide screen the projector adds 29.3 percent if nothing more is handed in, 96 percent at most, and the average the rest needs for an A minus.',
    layout: 'centre',
    // A phone gets the gradebook's course card, which has its own surface.
    place: 'relative w-[248px] sm:w-[min(616px,_calc(100%_-_48px))]',
    frame: `${PAPER} max-sm:rounded-none max-sm:border-0 max-sm:bg-transparent`,
    inner: 'sm:px-8 sm:pb-7 sm:pt-8',
  },
];
