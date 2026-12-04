/**
 * The study guides and flashcard decks the sample student has by two stops
 * of the term: the guides home on the stage's Saturday (its newest card is
 * the stage's own Exam 2 guide, passed in, so it follows the stage's quiz;
 * then the same morning's STAT 101 Quiz 4 guide, the one the 'more' slot
 * opens, ../more-c/guide; then Exam 1's), and the flashcard decks on the
 * Monday finals start. Card shapes are the app's (lib/studyGuide/types
 * GuideCard; flashcards/home/decksModel Deck), and every word a deck says
 * about itself comes from the flashcards home's own helpers.
 *
 * No deck says what is due: the app keeps no review schedule (every card's
 * `due_at` is None, backend/services/flashcards/cards.py), so the home's
 * "due" deck never appears; the home shows everything, then the saved sets.
 */
import { PALETTE_ALL, setPalettes, type Deck } from '@/components/flashcards/home/decksModel';
import { deckFact, masteryCounts, peekNames, plural } from '@/components/flashcards/home/flashcardsModel';
import type { FlashcardSet } from '@/lib/flashcardSetsApi';
import type { GuideCard, Tier } from '@/lib/studyGuide/types';
import { weights } from '@/lib/landing/planWeights';
import { tierFor } from '@/lib/graph/nodeStyle';
import { CROP_GUIDE } from '../more-c/guide';
import { masteryOn } from './history';
import { MA242, STOP_DAY, SYLLABUS_DATES } from './term';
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

/** When the Exam 1 guide was written: the Saturday of week 3. */
const EXAM_1_MADE = new Date(2026, 8, 26, 14, 0);
const EXAM_1_CONCEPTS = ['Matrices', 'Vector spaces', 'Vectors'];
/** Its sections at the tiers their mastery had then (./history), weighed as
 *  the planner does. */
const EXAM_1_TIERS: Tier[] = (() => {
  const then = masteryOn(EXAM_1_MADE);
  return EXAM_1_CONCEPTS.map((c) => tierFor(then.get(`${MA242}:${c}`) ?? 0));
})();
const EXAM_1_BARS = EXAM_1_CONCEPTS.map((title, i) => ({
  title,
  tier: EXAM_1_TIERS[i],
  weight: weights(EXAM_1_TIERS)[i],
}));

/** The guides written before the stage's: STAT 101's Quiz 4 that morning,
 *  and MA 242's Exam 1 in week 3, its tiers as they stood then. */
export const EARLIER_GUIDES: GuideCard[] = [
  CROP_GUIDE,
  guide({
    id: 'sample-guide-ma242-exam-1',
    title: 'Exam 1: vectors and matrices',
    course_id: MA242,
    course_name: 'Linear Algebra',
    course_code: 'MA 242',
    scope_label: 'Exam 1',
    generated_at: EXAM_1_MADE.toISOString(),
    saved_at: new Date(2026, 8, 26, 14, 5).toISOString(),
    bars: EXAM_1_BARS,
    // plan.py MINUTES_PER_SECTION: 5 a section at standard depth.
    counts: { sections: EXAM_1_BARS.length, blocks: 4, practice: 2, minutes: 5 * EXAM_1_BARS.length },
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

/** Cards per concept the student has made by finals. */
const CARDS: Readonly<Record<string, number>> = {
  Vectors: 6,
  Matrices: 7,
  'Vector spaces': 6,
  Determinants: 8,
  Orthogonality: 7,
  Eigenvalues: 10,
  Diagonalization: 8,
};

const sum = (names: string[]) => names.reduce((n, name) => n + (CARDS[name] ?? 0), 0);

/** The decks the flashcards home shows for MA 242 when finals start:
 *  everything, then the saved sets, newest first. */
export function finalsDecks(): Deck[] {
  const today = STOP_DAY.finals;
  const concepts = finalsConcepts();
  const all = Object.keys(CARDS);
  const palettes = setPalettes(SETS);
  const base = { generate: [], set: null, onlyDue: false, shuffle: true };
  return [
    {
      ...base, id: 'auto:all', kind: 'all', name: 'All of MA 242', tag: 'everything',
      meta: `${plural(all.length, 'concept')} · ${plural(sum(all), 'card')}`, names: all, cards: sum(all),
      peek: peekNames(all), mastery: masteryCounts(all, concepts), fact: null, palette: PALETTE_ALL,
    },
    ...[...SETS].reverse().map((s): Deck => {
      const exam = s.exam_id === FINAL.id ? FINAL : EXAM_2;
      return {
        ...base, id: s.id, kind: 'set', name: s.name, tag: exam.title, set: s,
        meta: [plural(s.concepts.length, 'concept'), plural(sum(s.concepts), 'card')].join(' · '),
        names: s.concepts, generate: s.concepts, cards: sum(s.concepts), peek: peekNames(s.concepts),
        mastery: masteryCounts(s.concepts, concepts), fact: deckFact({ exam: examRef(exam), today, missing: 0 }),
        palette: palettes.get(s.id) ?? 'blue',
      };
    }),
  ];
}
