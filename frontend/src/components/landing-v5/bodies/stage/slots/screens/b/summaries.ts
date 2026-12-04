/**
 * Each desk window's one sentence for a reader who cannot see it (screens
 * variant b), from the same fixtures the window draws, so the two never
 * disagree. The readiness sentence follows the thread store, as its window
 * does.
 */
import { projectGrade } from '@/components/Gradebook/GradeProjector';
import { DESK_ASSIGNMENTS, DESK_CATEGORIES } from '@/lib/landing/slots/screens-b/grades';
import { deskReadiness } from '@/lib/landing/slots/screens-b/readiness';
import type { WindowId } from './layout';

const projection = projectGrade(DESK_CATEGORIES, DESK_ASSIGNMENTS);
const now = projection ? `${projection.current.toFixed(1)}%` : 'no grade yet';

function readinessLine(store: number): string {
  const { ready, concepts } = deskReadiness(store);
  const trend = ready.trend === 0 ? 'no change this week' : `${ready.trend > 0 ? 'up' : 'down'} ${Math.abs(ready.trend)} points this week`;
  return `The Study hub: ${ready.pct}% ready for MA 242’s Exam 2, ${trend}, over its ${concepts.length} concepts.`;
}

export function windowSummary(id: WindowId, store: number): string {
  switch (id) {
    case 'calendar':
      return 'The calendar’s month view around MA 242’s Exam 2 on Tuesday, October 20, with the problem sets, labs and quizzes of three courses on either side.';
    case 'guide':
      return 'A study guide card for MA 242’s Exam 2: its space bar gives Eigenvalues the most room.';
    case 'readiness':
      return readinessLine(store);
    case 'flashcards':
      return 'A screenshot of a flashcard review: card 1 of 6, “What is an eigenvalue?”, before it is turned over.';
    case 'grades':
      return `MA 242’s grade projector: ${now} now, with what the remaining work must average for the next letter.`;
    default:
      return 'MA 242 in the Library: two lectures, a problem set and the syllabus, each with a one-line summary.';
  }
}
