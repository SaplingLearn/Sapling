/**
 * Each desk sheet's one sentence for a reader who cannot see it (screens
 * variant b), from the same fixtures the sheet draws, so the two never
 * disagree, and naming only what the sheet shows. The Study and guide
 * sentences follow the thread store, as their sheets do.
 */
import { stageGuide } from '@/lib/landing/bodies/stage/guide';
import { letterFor } from '@/lib/landing/slots/more-a/grades';
import { TOUR_GRADES } from '@/lib/landing/slots/more-b/grades';
import { DECK, DECK_AT, DECK_RATINGS } from '@/lib/landing/slots/more-c/study';
import { deskReadiness } from '@/lib/landing/slots/screens-b/readiness';
import type { WindowId } from './layout';

const listed = (names: readonly string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

function gradesLine(): string {
  const { percent, categories } = TOUR_GRADES;
  const grade = percent === null ? 'no grade yet' : `${letterFor(percent)}, ${percent.toFixed(1)}%, so far`;
  const parts = listed(categories.map((c) => `${c.name.toLowerCase()} ${c.weight}%`));
  return `MA 242 in Grades: ${grade}, on a bar split by the syllabus’s weights (${parts}), with the cutoffs for D, C, B and A marked.`;
}

function studyLine(store: number): string {
  const { ready, concepts } = deskReadiness(store);
  const trend = ready.trend === 0 ? 'no change this week' : `${ready.trend > 0 ? 'up' : 'down'} ${Math.abs(ready.trend)} points this week`;
  return `The Study page for MA 242 with Exam 2 selected: ${ready.pct}% ready for it, ${trend}, a square for each of its ${concepts.length} concepts.`;
}

export function windowSummary(id: WindowId, store: number): string {
  switch (id) {
    case 'study':
      return studyLine(store);
    case 'calendar':
      return 'The calendar page on its Agenda for next week: MA 242’s Exam 2 on Tuesday, October 20, in 3 days; CS 112’s PS 7 on Wednesday, in 4 days; STAT 101’s Quiz 4 on Friday, in 6 days.';
    case 'library':
      return 'MA 242’s folder in the Library: lecture slides, each drawn as a small first page made from the summary Sapling read from it.';
    case 'cards':
      return `A flashcard review on Eigenvalues: card ${DECK_AT + 1} of ${DECK.length}, ${Object.keys(DECK_RATINGS).length} rated so far, “${DECK[DECK_AT].front}”, before it is turned over.`;
    case 'guide':
      return `The study guides page: the card for “${stageGuide(store).title}”, made today, with where it spends its space, its sections, practice questions and minutes.`;
    default:
      return gradesLine();
  }
}
