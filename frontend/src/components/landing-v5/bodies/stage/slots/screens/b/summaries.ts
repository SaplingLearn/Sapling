/**
 * Each desk sheet's one sentence for a reader who cannot see it (screens
 * variant b), from the same fixtures the sheet draws, so the two never
 * disagree. The Study sentence follows the thread store, as its sheet does.
 */
import { LIBRARY_DOCS } from '@/lib/landing/slots/more-a/library';
import { TOUR_GRADES } from '@/lib/landing/slots/more-b/grades';
import { DECK, DECK_AT } from '@/lib/landing/slots/more-c/study';
import { deskReadiness } from '@/lib/landing/slots/screens-b/readiness';
import type { WindowId } from './layout';

const grade = TOUR_GRADES.percent === null ? 'no grade yet' : `${TOUR_GRADES.letter}, ${TOUR_GRADES.percent.toFixed(1)}%`;

function studyLine(store: number): string {
  const { ready, concepts } = deskReadiness(store);
  const trend = ready.trend === 0 ? 'no change this week' : `${ready.trend > 0 ? 'up' : 'down'} ${Math.abs(ready.trend)} points this week`;
  return `The Study page for MA 242 with Exam 2 selected: ${ready.pct}% ready for it, ${trend}, over its ${concepts.length} concepts.`;
}

export function windowSummary(id: WindowId, store: number): string {
  switch (id) {
    case 'study':
      return studyLine(store);
    case 'calendar':
      return 'The calendar page on its Agenda: MA 242’s Exam 2 on Tuesday, October 20, in 3 days, then CS 112’s PS 7 the next day.';
    case 'library':
      return `MA 242’s folder in the Library, opening on ${LIBRARY_DOCS[0].file_name}, drawn with the summary Sapling read from it.`;
    case 'cards':
      return `A flashcard review on Eigenvalues: card ${DECK_AT + 1} of ${DECK.length}, “${DECK[DECK_AT].front}”, before it is turned over.`;
    case 'guide':
      return 'The study guides page: a guide for MA 242’s Exam 2 and one for STAT 101’s Quiz 4, each showing where it spends its space.';
    default:
      return `MA 242 in Grades: ${grade} so far, the grade split by the syllabus’s weights.`;
  }
}
