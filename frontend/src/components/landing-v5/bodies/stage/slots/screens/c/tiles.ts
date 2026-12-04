/**
 * The rail's tiles, in order (variant c of the screens slot). Each is one
 * corner of the app the page has not shown yet (the loop showed the graph,
 * the tutor and the quiz; the section before this one the calendar, study
 * guides, flashcards and grades), cut down to its one telling detail at the
 * app's own size. Three widths, never an even row: the first tile is the
 * largest (920 px, the roadmap's four columns whole), a wide tile (696 px)
 * holds a piece of a page that runs off its edges, a narrow one (372 px) a
 * single card in the middle. A wide tile follows the first, so at any window
 * width the row's right edge cuts a tile well short of its end.
 *
 * Every caption is a bold lead-in, what it does for the student, then one
 * short line, true of the app as it is (where each is checked: the report
 * of the round, and the fixture each piece reads, lib/landing/slots/screens-c).
 */

export type TileKey = 'roadmap' | 'today' | 'library' | 'readiness' | 'badges' | 'daily';

export interface TileSpec {
  key: TileKey;
  size: 'hero' | 'wide' | 'narrow';
  /** The caption's bold lead-in. */
  lead: string;
  /** The rest of the caption: one short sentence that names the page. */
  line: string;
  /** The picture's accessible name. */
  name: string;
  /** One sentence for a reader who cannot see the picture. */
  summary: string;
  /** `bleed`: a piece of a page, from its top left, running off the tile's
   *  right and bottom edges. `centre`: one card alone in the middle. */
  layout: 'bleed' | 'centre';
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
    size: 'hero',
    lead: 'See what comes first.',
    line: 'Pick a concept on the Study roadmap and it marks what it needs and what it unlocks.',
    name: 'Study, MA 242’s roadmap for Exam 2',
    summary:
      'The roadmap of the five concepts on Exam 2 in columns, Eigenvalues picked: Vector spaces and Determinants are tagged Needed first, Diagonalization Unlocks, and Orthogonality is dimmed.',
    layout: 'bleed',
    // The hub's grid at this width: three columns, Goal folding under the
    // first, so every marked concept is in the picture; a phone gets two.
    place: `${BLEED} h-[560px] w-[888px] max-sm:w-[480px]`,
    frame: PAGE,
    inner: 'px-6 pt-2',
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
    key: 'today',
    size: 'narrow',
    lead: 'A plan for today.',
    line: 'The dashboard picks your last session, your weakest concept and the nearest deadline.',
    name: 'Dashboard, today’s plan',
    summary:
      'Six days in a row, Monday to Saturday; then today’s plan, 1 of 2 done: a quiz on Eigenvalues, reviewed today and ticked, and Resume Eigenvalues in MA 242, left off 3 days ago.',
    layout: 'centre',
    place: 'relative w-[calc(100%_-_16px)] sm:w-[316px]',
    frame: BARE,
  },
  {
    key: 'readiness',
    size: 'narrow',
    lead: 'Know where you stand.',
    line: 'One figure for the next exam, from the concepts it covers.',
    name: 'Study, readiness for Exam 2',
    summary:
      'The Study page’s readiness for MA 242’s Exam 2: a percentage, this week’s change, and a square for each of the five concepts on the exam in its mastery colour.',
    layout: 'centre',
    place: 'relative w-[calc(100%_-_16px)] sm:w-[316px]',
    frame: `${PAGE} bg-bg-panel`,
    // A chip is one line: on a phone the figure's column is narrow.
    inner: 'p-3 sm:p-6 [&_.chip]:whitespace-nowrap',
  },
  {
    key: 'badges',
    size: 'wide',
    lead: 'Badges along the way.',
    line: 'Sessions, streaks, cards and quizzes earn them, and each one pays XP.',
    name: 'Achievements, Activity badges',
    summary:
      'The Activity badges, 2 of 9 earned: First Steps and Quick Draw with the day each was earned; Early Bird locked; Night Owl at 0 of 1; On Fire at 6 of a 7-day streak.',
    layout: 'bleed',
    // Closer to the corner than the other windows, so the second row's
    // progress (On Fire, 6 of 7) is in the picture.
    place: 'absolute left-5 top-5 h-[560px] w-[900px] sm:left-6 sm:top-6 max-sm:w-[600px]',
    frame: PAGE,
    inner: 'px-6 pt-5',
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
