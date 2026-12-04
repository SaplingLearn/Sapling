/**
 * What variant C says: four question-and-answer lines, each a fact the app
 * backs, and the crop that proves it. Checked against the code:
 *
 *   calendar    agents/syllabus_extraction.py reads dated work off a
 *               syllabus into the calendar (source "syllabus"; the item
 *               card says "From your syllabus").
 *   guide       services/study_guides/plan.py gives a weak concept more
 *               room when the guide uses the student's history (the
 *               default); the reader says "More room where you are weakest".
 *               The crop's bar is that planner's `weights`, ported
 *               (lib/landing/slots/more-c/guide), on the graph's tiers.
 *   flashcards  services/flashcards/generation.py grounds the cards on the
 *               student's own library documents for the course. (There is
 *               no review scheduler: `rate_card` records the rating only, so
 *               nothing here says cards come back on a schedule.)
 *   note        routes/notes.py "extract-concepts" (:434) finds the concepts
 *               a note mentions, puts them on the graph and links them: the
 *               notetaker's "Extract concepts" button, one tap, no confirm
 *               (app/(shell)/notetaker/page.tsx onExtract). A concept can
 *               also be linked by hand. Linking is never automatic, so the
 *               line says "one tap", not "as you write".
 *
 * A line is its question, then its answer, each on its own line (C.tsx
 * balances the answer's own wrap).
 */
import { growTarget, tierWord } from '@/lib/landing/bodies/stage/story';
import { CROP_GUIDE, GUIDE_DAYS } from '@/lib/landing/slots/more-c/guide';
import { DECK, DECK_AT } from '@/lib/landing/slots/more-c/study';
import { THREAD_CONCEPT } from '@/lib/landing/thread';

export type LineKey = 'calendar' | 'guide' | 'flashcards' | 'note';

export interface Line {
  key: LineKey;
  question: string;
  answer: string;
  /** The crop's accessible name. */
  name: string;
  /** One sentence on the crop for a reader who cannot see it; `store` is
   *  the thread store's mastery. */
  summary: (store: number) => string;
}

const GUIDE_BARS = CROP_GUIDE.content.sections.map((s) => `${s.title} ${s.weight}%, ${s.tier}`).join('; ');

export const LINES: readonly Line[] = [
  {
    key: 'calendar',
    question: 'Exam dates?',
    answer: 'Read off your syllabus.',
    name: 'Calendar',
    summary: () =>
      'The calendar’s month grid for the weeks of 12 and 19 October, today Saturday the 17th: MA 242’s Exam 2 on Tuesday the 20th, beside problem sets, a lab and a quiz, each read off a syllabus.',
  },
  {
    key: 'guide',
    question: 'Study guides?',
    answer: 'More room where you’re weakest.',
    name: 'Study guide',
    summary: () =>
      `The top of a study guide for STAT 101’s Quiz 4, ${GUIDE_DAYS} days away. Its space bar: ${GUIDE_BARS}.`,
  },
  {
    key: 'flashcards',
    question: 'Flashcards?',
    answer: 'Written from your course files.',
    name: 'Flashcards',
    summary: () =>
      `A flashcard on ${THREAD_CONCEPT}, card ${DECK_AT + 1} of ${DECK.length}: “${DECK[DECK_AT].front}” On its back: “${DECK[DECK_AT].back}”`,
  },
  {
    key: 'note',
    question: 'Notes?',
    answer: 'One tap links their concepts.',
    name: 'Note',
    summary: (store) =>
      `A lecture note’s linked concepts, each with its mastery: ${THREAD_CONCEPT}, ${tierWord(growTarget(store))}; Determinants, learning; Diagonalization, unexplored.`,
  },
];
