/**
 * The rail's tiles, in order (variant c of the screens slot). Each is one
 * corner of the app the page has not shown yet (the loop showed the graph,
 * the tutor and the quiz), at the app's own size (1:1, never scaled).
 *
 * The row has a rhythm, not a run of equal plates: three widths and four
 * heights. The roadmap leads, on the one stronger ground; the Library and
 * the daily goal are crops that run off their plates' edges (a page's
 * corner, the top of a card); the plan sits whole and close in its mat. At
 * 1440 px the first screen shows two tiles whole and half of a third.
 *
 * Every caption is a bold lead-in, what it does for the student, then one
 * short line, true of the app as it is (where each is checked: the report
 * of the round, and the fixture each piece reads, lib/landing/slots/screens-c).
 */

import { cn } from '@/lib/cn';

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
  /** `bleed`: a fixed window onto a page, from its top left, running off
   *  the plate's right and bottom edges. `crop`: a card at its own height,
   *  placed so the plate cuts it. `centre`: the piece whole in the middle. */
  layout: 'bleed' | 'crop' | 'centre';
  /** The plate: its height per breakpoint and its ground (tokens only). */
  ground: string;
  /** The frame's box on the plate, per breakpoint. */
  place: string;
  /** The frame's surface: none (the piece is a card of its own) or the
   *  app's page, for a piece that lies on the page in the app. */
  frame: string;
  /** Classes for the box the piece fills (padding). */
  inner?: string;
}

/** A piece with no surface of its own: it lies on the plate's ground. */
const BARE = 'rounded-none border-0 bg-transparent shadow-none';
/** A piece that lies on the app's page: a window onto that page. */
const PAGE = 'rounded-lg border-border bg-bg shadow-none';
/** The plates' ground, a step darker than the page; the lead tile's, two. */
const PLATE = 'bg-moss-100';
const LEAD = 'bg-moss-200';

/** The Library's card grid at the app's size (components/library/
 *  LibraryBody: `minmax(250px, 1fr)`, `gap-6`), three across. */
export const LIBRARY_GRID = 'grid grid-cols-[repeat(3,_250px)] gap-6';

export const TILES: readonly TileSpec[] = [
  {
    key: 'roadmap',
    size: 'feature',
    lead: 'See what comes first.',
    line: 'Pick a concept on the Study roadmap and it marks what it needs and what it unlocks.',
    name: 'Study, MA 242’s roadmap for Exam 2',
    summary:
      'The roadmap of the five concepts on Exam 2 in columns, Eigenvalues picked: Vector spaces and Determinants are tagged Needed first, Diagonalization Unlocks, and Orthogonality is dimmed.',
    layout: 'centre',
    // Two columns from the small breakpoint up (what it needs in the first
    // row, the picked concept and what it unlocks in the second); a phone's
    // one column is taller, and so is its plate, so every mark shows.
    ground: cn(LEAD, 'h-[590px] sm:h-[452px]'),
    place: 'relative w-[calc(100%_-_24px)] sm:w-[536px]',
    frame: PAGE,
    inner: 'px-4 pt-1 sm:px-6 sm:pt-2',
  },
  {
    key: 'today',
    size: 'narrow',
    lead: 'A plan for today.',
    line: 'Your last session and a quiz on a weak spot, ticked off as you do them.',
    name: 'Dashboard, today’s plan and courses',
    summary:
      'Today’s plan, 1 of 2 done: a quiz on Eigenvalues, reviewed today and ticked, and Resume Eigenvalues in MA 242, left off 3 days ago; then the three courses, each with its share of concepts mastered.',
    layout: 'centre',
    ground: cn(PLATE, 'h-[420px] sm:h-[416px]'),
    place: 'relative w-[calc(100%_-_24px)] sm:w-[300px]',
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
    ground: cn(PLATE, 'h-[420px] sm:h-[500px]'),
    place: 'absolute left-5 top-5 h-[600px] w-[820px] sm:left-10 sm:top-10',
    frame: BARE,
  },
  {
    key: 'daily',
    size: 'narrow',
    lead: 'Set a daily goal.',
    line: 'Minutes are estimated from your quizzes, flashcards and tutor chats.',
    name: 'Study, daily goal',
    summary:
      '22 of a 30-minute goal today, and this week’s bars: the goal met 2 of 6 days. Below, cut off by the picture, today’s minutes by activity.',
    layout: 'crop',
    // The card's top: the goal and the week, cut under the week's bars.
    ground: cn(PLATE, 'h-[284px] sm:h-[296px]'),
    place: 'absolute left-5 top-8 w-[calc(100%_-_8px)] sm:left-8 sm:top-9 sm:w-[316px]',
    frame: BARE,
  },
];
