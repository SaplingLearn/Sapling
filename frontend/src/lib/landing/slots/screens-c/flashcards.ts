/**
 * One saved flashcard set on the Flashcards home, for the screens rail
 * (variant c): the set a student made from Exam 2's quick pick, drawn as the
 * home draws a saved set's deck (components/flashcards/home/decksModel
 * `buildDecks`, its "set" branch). Its peek, mastery and fact come from the
 * home's own helpers: the concepts' tiers are the Study hub's reading of the
 * same Saturday (./study), and the fact is the exam's countdown.
 */
import type { FlashcardSet } from '@/lib/flashcardSetsApi';
import type { Deck } from '@/components/flashcards/home/decksModel';
import { deckFact, masteryCounts, peekNames, plural } from '@/components/flashcards/home/flashcardsModel';
import { SATURDAY } from '@/lib/landing/bodies/week/week';
import { THREAD_COURSE_ID } from '@/lib/landing/thread';
import { EXAM_2, EXAM_2_CONCEPTS, courseConcepts } from './study';

/** Cards in the set (four or five per concept, as Start makes them) and
 *  how many of them the review schedule says are due on Saturday. */
const CARDS = 22;
const DUE = 7;

const SET: FlashcardSet = {
  id: 'sample-set-exam2',
  name: 'Exam 2 review',
  course_id: THREAD_COURSE_ID,
  concepts: [...EXAM_2_CONCEPTS],
  options: { only_due: false, shuffle: true },
  exam_id: EXAM_2.id,
  created_at: '2027-03-01T20:00:00Z',
  updated_at: '2027-03-01T20:00:00Z',
};

/** The set's deck on Saturday, the thread concept at the store's value. */
export function examDeck(store: number): Deck {
  const names = [...EXAM_2_CONCEPTS];
  return {
    id: SET.id,
    kind: 'set',
    name: SET.name,
    tag: EXAM_2.title,
    // The home's setMeta line: "5 concepts · 22 cards · 7 due".
    meta: [plural(names.length, 'concept'), plural(CARDS, 'card'), `${DUE} due`].join(' · '),
    names,
    generate: names,
    cards: CARDS,
    peek: peekNames(names),
    mastery: masteryCounts(names, courseConcepts(store)),
    fact: deckFact({ exam: EXAM_2, today: SATURDAY, missing: 0 }),
    palette: 'blue',
    set: SET,
    onlyDue: false,
    shuffle: true,
  };
}
