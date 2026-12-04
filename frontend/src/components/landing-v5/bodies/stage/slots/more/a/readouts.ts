/**
 * Each row's read-out: one fact from the sample its pane draws, worked out
 * from the same fixtures by the app's own functions, never typed. It is what
 * a closed row shows that a list of questions could not: Exam 2's countdown
 * (the guide's chip), the deck's size, October's load (the calendar's own
 * month line), the grade so far (the gradebook's projection, before the
 * predictor's scores), and how many files the library holds.
 */
import { projectGrade } from '@/components/Gradebook/GradeProjector';
import { daysBetween } from '@/components/calendar/v2/calendarModel';
import { CALENDAR_ITEMS, MONTH_LINE } from '@/lib/landing/slots/more-a/calendar';
import { SAMPLE_DECK } from '@/lib/landing/slots/more-a/cards';
import { GRADE_ASSIGNMENTS, GRADE_CATEGORIES, letterFor } from '@/lib/landing/slots/more-a/grades';
import { LIBRARY_DOCS } from '@/lib/landing/slots/more-a/library';
import { TODAY } from '@/lib/landing/slots/more-a/semester';
import { plural } from '@/lib/plural';
import type { ToolKey } from './tools';

function examCountdown(): string {
  const exam = CALENDAR_ITEMS.find((i) => i.kind === 'Exam');
  return exam ? `${exam.title} in ${plural(daysBetween(TODAY, exam.day), 'day')}` : '';
}

function gradeSoFar(): string {
  const now = projectGrade(GRADE_CATEGORIES, GRADE_ASSIGNMENTS)?.current;
  return now === undefined ? '' : `${now.toFixed(1)}% ${letterFor(now)} so far`;
}

export const READOUTS: Record<ToolKey, string> = {
  guide: examCountdown(),
  cards: plural(SAMPLE_DECK.length, 'card'),
  // "12 due in October" (the month line, before its exam count).
  calendar: MONTH_LINE.split(',')[0],
  grades: gradeSoFar(),
  library: plural(LIBRARY_DOCS.length, 'file'),
};
