/**
 * The rail's tiles, in order (variant c of the screens slot). Each is one
 * corner of the app the page has not shown yet (the loop showed the graph,
 * the tutor and the quiz), cut down to its one telling detail at the app's
 * own size. Three widths, never an even row: the roadmap first (580 px, the
 * hub's grid in two columns, needs above the picked concept and what it
 * unlocks), a narrow tile (336 px) next with one column of cards, then a
 * wide one (696 px) holding a piece of a page that runs off its edges. At
 * 1440 px the first screen shows two tiles whole and most of half a third.
 *
 * Every caption is a bold lead-in, what it does for the student, then one
 * short line, true of the app as it is (where each is checked: the report
 * of the round, and the fixture each piece reads, lib/landing/slots/screens-c).
 */

export type TileKey = 'roadmap' | 'today' | 'library' | 'daily';

export interface TileSpec {
  key: TileKey;
  size: 'feature' | 'wide' | 'narrow';
  /** The caption's bold lead-in. */
  lead: string;
  /** The rest of the caption: one short sentence that names the page. */
  line: string;
  /** The picture's accessible name. */
  name: string;
  /** One sentence for a reader who cannot see the picture. */
  summary: string;
  /** `bleed`: a piece of a page, from its top left, running off the tile's
   *  right and bottom edges. `centre`: the piece whole in the middle.
   *  `centre-sm`: whole in the middle from the small breakpoint up; on a
   *  phone it bleeds, its place choosing which part shows. */
  layout: 'bleed' | 'centre' | 'centre-sm';
  /** The frame's box on the tile, per breakpoint. */
  place: string;
  /** The frame's surface: none (the piece is a card of its own) or the
   *  app's page, for a piece that lies on the page in the app. */
  frame: string;
  /** Classes for the box the piece fills (padding). */
  inner?: string;
}

/** A piece with no surface of its own: it lies on the tile's ground. */
const BARE = 'rounded-none border-0 bg-transparent shadow-none';
/** A piece that lies on the app's page: a window onto that page. */
const PAGE = 'rounded-lg border-border bg-bg shadow-none';
/** Where a bleeding window starts on its tile. */
const BLEED = 'absolute left-5 top-5 sm:left-10 sm:top-10';

export const TILES: readonly TileSpec[] = [
  {
    key: 'roadmap',
    size: 'feature',
    lead: 'See what comes first.',
    line: 'Pick a concept on the Study roadmap and it marks what it needs and what it unlocks.',
    name: 'Study, MA 242’s roadmap for Exam 2',
    summary:
      'The roadmap of the five concepts on Exam 2 in columns, Eigenvalues picked: Vector spaces and Determinants are tagged Needed first, Diagonalization Unlocks, and Orthogonality is dimmed.',
    layout: 'centre-sm',
    // Two columns from the small breakpoint up: what it needs in the first
    // row, the picked concept and what it unlocks in the second. A phone's
    // single column is taller than the tile, so the window starts at
    // Building On: Determinants, Eigenvalues and Diagonalization all show.
    place:
      'relative w-[536px] max-sm:absolute max-sm:inset-x-2 max-sm:top-[-150px] max-sm:w-auto',
    frame: PAGE,
    inner: 'px-6 pt-2',
  },
  {
    key: 'today',
    size: 'narrow',
    lead: 'A plan for today.',
    line: 'Your last session and a quiz on a weak spot; a deadline joins once it is three days out.',
    name: 'Dashboard, today’s plan and courses',
    summary:
      'Today’s plan, 1 of 2 done: a quiz on Eigenvalues, reviewed today and ticked, and Resume Eigenvalues in MA 242, left off 3 days ago; then the three courses, each with its share of concepts mastered.',
    layout: 'centre',
    place: 'relative w-[calc(100%_-_16px)] sm:w-[300px]',
    frame: BARE,
  },
  {
    key: 'library',
    size: 'wide',
    lead: 'Upload once.',
    line: 'Every file you add to the Library is read, summed up, filed by type and linked to its concepts.',
    name: 'Library, MA 242’s files',
    summary:
      'Six of MA 242’s files as cards, each with a miniature first page: its title, the first lines of its summary and the first concept found in it, then its course, type and page count.',
    layout: 'bleed',
    place: `${BLEED} h-[560px] w-[756px]`,
    frame: BARE,
  },
  {
    key: 'daily',
    size: 'narrow',
    lead: 'Set a daily goal.',
    line: 'Minutes are estimated from your quizzes, flashcards and tutor chats.',
    name: 'Study, daily goal',
    summary:
      '22 of a 30-minute goal today; this week’s bars, the goal met 2 of 6 days; today 6 minutes of quiz, 16 of flashcards and none with the tutor.',
    layout: 'centre',
    place: 'relative w-[calc(100%_-_32px)] sm:w-[300px]',
    frame: BARE,
  },
];
