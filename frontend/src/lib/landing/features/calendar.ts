/**
 * The Calendar feature card's sample (components/landing-v5/bodies/stage/
 * features/art/calendar): MA 242's syllabus, as the app's calendar receives
 * it once the syllabus is read, on the sample semester (lib/landing/
 * sampleCourse: Linear Algebra, Eigenvalues the weak concept). The card is
 * set on the Monday of the week before Exam 2 (Tuesday, October 20), the
 * stage's Monday (lib/landing/bodies/stage/story). Fixture data, never a
 * real account; every date fixed.
 */
import type { Assignment, EnrolledCourse } from '@/lib/api';

/** The calendar's today: Monday, October 12, 2026. */
export const CALENDAR_TODAY = new Date(2026, 9, 12, 9, 0, 0);

export const CALENDAR_COURSE_ID = 'sample-ma242';

/** MA 242 as the calendar's course list has it (no colour of its own: the
 *  app's fallback for its id, the graph's MA 242 colour). */
export const CALENDAR_COURSE: EnrolledCourse = {
  enrollment_id: 'sample-ma242-fall-2026',
  course_id: CALENDAR_COURSE_ID,
  course_code: 'MA 242',
  course_name: 'Linear Algebra',
  school: '',
  department: 'Mathematics',
  color: null,
  nickname: null,
  node_count: 7,
  enrolled_at: '2026-09-01T12:00:00Z',
  term: 'Fall 2026',
};

/** The syllabus file the student imports. */
export const SYLLABUS_FILE = { name: 'ma242_syllabus.pdf', size: '0.3 MB', type: 'PDF' } as const;

/** Exam 2's id: the item the card opens. */
export const EXAM_2_ID = 'ma242-exam-2';

const item = (id: string, title: string, due: string, type: 'homework' | 'quiz' | 'exam', notes = ''): Assignment => ({
  id: `ma242-${id}`,
  user_id: 'sample-student',
  title,
  due_date: due,
  assignment_type: type,
  notes,
  course_id: CALENDAR_COURSE_ID,
  course_code: 'MA 242',
  course_name: 'Linear Algebra',
  semester: 'Fall 2026',
  source: 'syllabus',
});

/** Every date the syllabus gives, soonest first: a problem set most
 *  Tuesdays, a quiz every other Thursday, two midterms and the final. */
export const SYLLABUS_DATES: readonly Assignment[] = [
  item('quiz-1', 'Quiz 1', '2026-09-03', 'quiz'),
  item('ps-1', 'Problem set 1', '2026-09-08', 'homework'),
  item('ps-2', 'Problem set 2', '2026-09-15', 'homework'),
  item('quiz-2', 'Quiz 2', '2026-09-17', 'quiz'),
  item('ps-3', 'Problem set 3', '2026-09-22', 'homework'),
  item('exam-1', 'Exam 1', '2026-09-29', 'exam', 'Chapters 1 to 3.'),
  item('quiz-3', 'Quiz 3', '2026-10-01', 'quiz'),
  item('ps-4', 'Problem set 4', '2026-10-06', 'homework'),
  item('ps-5', 'Problem set 5', '2026-10-13', 'homework'),
  item('quiz-4', 'Quiz 4', '2026-10-15', 'quiz'),
  item('exam-2', 'Exam 2', '2026-10-20', 'exam', 'Chapters 4 and 5: determinants, eigenvalues and diagonalization. In class, closed book, one page of notes.'),
  item('ps-6', 'Problem set 6', '2026-10-23', 'homework'),
  item('quiz-5', 'Quiz 5', '2026-10-29', 'quiz'),
  item('ps-7', 'Problem set 7', '2026-11-06', 'homework'),
  item('final', 'Final exam', '2026-12-15', 'exam', 'Cumulative.'),
];

/** The concepts Exam 2 covers (the course outline's link from the exam to
 *  its concepts): the Exam 2 study guide's four sections. */
export const EXAM_2_CONCEPTS = ['Eigenvalues', 'Diagonalization', 'Determinants', 'Vector spaces'] as const;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const spoken = (iso: string) => {
  const [, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}`;
};

/** What the upload says it found in the syllabus: its document summary. */
export function syllabusSummary(dates: readonly Assignment[] = SYLLABUS_DATES): string {
  const first = dates[0];
  const last = dates[dates.length - 1];
  return `MA 242’s Fall 2026 syllabus: ${dates.length} dates, from ${first.title} on ${spoken(first.due_date ?? '')} to the ${last.title.toLowerCase()} on ${spoken(last.due_date ?? '')}.`;
}
