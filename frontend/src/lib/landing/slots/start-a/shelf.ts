/**
 * The study guides and flashcard decks the sample student has by two stops
 * of the term: the guides home on the stage's Saturday (its newest card is
 * the stage's own Exam 2 guide, passed in, so it follows the stage's quiz),
 * and the flashcard decks on the Monday finals start. Card shapes are the
 * app's (lib/studyGuide/types GuideCard; flashcards/home/decksModel Deck),
 * and every word a deck says about itself comes from the flashcards home's
 * own helpers.
 */
import { PALETTE_ALL, PALETTE_DUE, setPalettes, type Deck } from '@/components/flashcards/home/decksModel';
import { deckFact, masteryCounts, peekNames, plural } from '@/components/flashcards/home/flashcardsModel';
import type { FlashcardSet } from '@/lib/flashcardSetsApi';
import type { GuideCard } from '@/lib/studyGuide/types';
import { CS112, MA242, STOP_DAY, SYLLABUS_DATES } from './term';
import { finalsConcepts } from './views';

// ── the guides home, Saturday of week 6 ──────────────────────────────────────

const guide = (card: Omit<GuideCard, 'semester' | 'scope_kind' | 'goal' | 'depth' | 'status' | 'created_at' | 'new_materials'>): GuideCard => ({
  ...card,
  semester: null,
  scope_kind: 'exam',
  goal: 'exam_prep',
  depth: 'standard',
  status: 'ready',
  created_at: card.generated_at ?? '',
  new_materials: 0,
});

/** The two guides written before the stage's: CS 112's midterm, two days
 *  earlier, and MA 242's Exam 1, in week 3. Tiers as they stood then. */
export const EARLIER_GUIDES: GuideCard[] = [
  guide({
    id: 'sample-guide-cs112-midterm',
    title: 'Midterm: trees and hashing',
    course_id: CS112,
    course_name: 'Data Structures',
    course_code: 'CS 112',
    scope_label: 'Midterm',
    generated_at: new Date(2026, 9, 15, 20, 10).toISOString(),
    saved_at: null,
    bars: [
      { title: 'Binary trees', tier: 'learning', weight: 34 },
      { title: 'Hashing', tier: 'learning', weight: 28 },
      { title: 'Recursion', tier: 'learning', weight: 22 },
      { title: 'Linked lists', tier: 'mastered', weight: 16 },
    ],
    counts: { sections: 4, blocks: 5, practice: 3, minutes: 40 },
  }),
  guide({
    id: 'sample-guide-ma242-exam-1',
    title: 'Exam 1: vectors and matrices',
    course_id: MA242,
    course_name: 'Linear Algebra',
    course_code: 'MA 242',
    scope_label: 'Exam 1',
    generated_at: new Date(2026, 8, 26, 14, 0).toISOString(),
    saved_at: new Date(2026, 8, 26, 14, 5).toISOString(),
    bars: [
      { title: 'Matrices', tier: 'learning', weight: 42 },
      { title: 'Vector spaces', tier: 'mastered', weight: 33 },
      { title: 'Vectors', tier: 'mastered', weight: 25 },
    ],
    counts: { sections: 3, blocks: 4, practice: 2, minutes: 25 },
  }),
];

// ── the flashcard decks, the Monday finals start ─────────────────────────────

const FINAL = SYLLABUS_DATES.find((d) => d.id === 'ma-final')!;
const EXAM_2 = SYLLABUS_DATES.find((d) => d.id === 'ma-exam2')!;
const examRef = (a: typeof FINAL) => ({ id: a.id, title: a.title, iso: a.due_date ?? '' });

const set = (id: string, name: string, concepts: string[], exam: typeof FINAL, created: Date): FlashcardSet => ({
  id,
  name,
  course_id: MA242,
  concepts,
  options: { only_due: false, shuffle: true },
  exam_id: exam.id,
  created_at: created.toISOString(),
  updated_at: created.toISOString(),
});

const SETS: FlashcardSet[] = [
  set('sample-set-exam-2', 'Eigenvalues and diagonalization', ['Eigenvalues', 'Diagonalization', 'Determinants'], EXAM_2, new Date(2026, 9, 13, 21, 0)),
  set('sample-set-final', 'Final review', ['Eigenvalues', 'Diagonalization', 'Orthogonality', 'Determinants'], FINAL, new Date(2026, 11, 6, 15, 0)),
];

/** Cards per concept the student has made, and how many come due today. */
const CARDS: Readonly<Record<string, { cards: number; due: number }>> = {
  Vectors: { cards: 6, due: 3 },
  Matrices: { cards: 7, due: 4 },
  'Vector spaces': { cards: 6, due: 0 },
  Determinants: { cards: 8, due: 3 },
  Orthogonality: { cards: 7, due: 2 },
  Eigenvalues: { cards: 10, due: 1 },
  Diagonalization: { cards: 8, due: 1 },
};

const sum = (names: string[], key: 'cards' | 'due') => names.reduce((n, name) => n + (CARDS[name]?.[key] ?? 0), 0);

/** The decks the flashcards home shows for MA 242 when finals start: what
 *  is due today, everything, then the two saved sets, newest last. */
export function finalsDecks(): Deck[] {
  const today = STOP_DAY.finals;
  const concepts = finalsConcepts();
  const all = Object.keys(CARDS);
  const dueNames = all.filter((n) => CARDS[n].due > 0);
  const due = sum(all, 'due');
  const palettes = setPalettes(SETS);
  const base = { generate: [], set: null, onlyDue: false, shuffle: true };
  return [
    {
      ...base, id: 'auto:due', kind: 'due', name: 'Due today', tag: 'due', meta: plural(due, 'card'), names: [], cards: due,
      peek: peekNames(dueNames), mastery: masteryCounts(dueNames, concepts), fact: null, palette: PALETTE_DUE, onlyDue: true,
    },
    {
      ...base, id: 'auto:all', kind: 'all', name: 'All of MA 242', tag: 'everything',
      meta: `${plural(all.length, 'concept')} · ${plural(sum(all, 'cards'), 'card')}`, names: all, cards: sum(all, 'cards'),
      peek: peekNames(all), mastery: masteryCounts(all, concepts), fact: null, palette: PALETTE_ALL,
    },
    ...[...SETS].reverse().map((s): Deck => {
      const exam = s.exam_id === FINAL.id ? FINAL : EXAM_2;
      const dueHere = sum(s.concepts, 'due');
      return {
        ...base, id: s.id, kind: 'set', name: s.name, tag: exam.title, set: s,
        meta: [plural(s.concepts.length, 'concept'), plural(sum(s.concepts, 'cards'), 'card'), dueHere ? `${dueHere} due` : ''].filter(Boolean).join(' · '),
        names: s.concepts, generate: s.concepts, cards: sum(s.concepts, 'cards'), peek: peekNames(s.concepts),
        mastery: masteryCounts(s.concepts, concepts), fact: deckFact({ exam: examRef(exam), today, missing: 0 }),
        palette: palettes.get(s.id) ?? 'blue',
      };
    }),
  ];
}
