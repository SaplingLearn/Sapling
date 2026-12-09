/**
 * MA 242's gradebook for the Grades feature card's recording (components/
 * landing-v5/bodies/stage/features/art/grades), in the app's own shape
 * (lib/types `GradebookCourse`), so the course gradebook's real pieces render
 * it as they render a course from the server. Nothing here is fetched or
 * written.
 *
 * It is the sample semester's Saturday (lib/landing/guide `GUIDE_READ_ON`,
 * three days before Exam 2): the syllabus gave the four categories, their
 * weights and the dated work still to come (the Final is a project and the
 * exam); Gradescope has the problem sets and the quizzes. Exam 1's score is not in yet. A sync pulls it in (one new
 * row), and the grade goes from a B+ to an A−. An A then needs about a 95 on
 * the final, which the predictor tries.
 */
import { GUIDE_READ_ON } from '@/lib/landing/guide';
import type { GradebookCourse, GradeCategory, GradedAssignment, LetterScaleTier } from '@/lib/types';

const COURSE_ID = 'sample-ma242';
const GRADESCOPE = 'https://www.gradescope.com/courses/824461/assignments';

/** The app's default letter scale (backend gradebook_service
 *  DEFAULT_LETTER_SCALE). */
const LETTER_SCALE: LetterScaleTier[] = [
  { letter: 'A', min: 93 },
  { letter: 'A-', min: 90 },
  { letter: 'B+', min: 87 },
  { letter: 'B', min: 83 },
  { letter: 'B-', min: 80 },
  { letter: 'C+', min: 77 },
  { letter: 'C', min: 73 },
  { letter: 'C-', min: 70 },
  { letter: 'D+', min: 67 },
  { letter: 'D', min: 63 },
  { letter: 'D-', min: 60 },
  { letter: 'F', min: 0 },
];

/** The syllabus's categories, in its order. */
export const GRADES_CATEGORY = {
  psets: 'ma242-psets',
  quizzes: 'ma242-quizzes',
  midterms: 'ma242-midterms',
  final: 'ma242-final',
} as const;

const CATEGORIES: GradeCategory[] = [
  { id: GRADES_CATEGORY.psets, name: 'Problem sets', weight: 20, sort_order: 0, drop_lowest: 1 },
  { id: GRADES_CATEGORY.quizzes, name: 'Quizzes', weight: 15, sort_order: 1, drop_lowest: 0 },
  { id: GRADES_CATEGORY.midterms, name: 'Midterms', weight: 35, sort_order: 2, drop_lowest: 0 },
  { id: GRADES_CATEGORY.final, name: 'Final', weight: 30, sort_order: 3, drop_lowest: 0 },
];

const work = (
  id: string,
  title: string,
  category: string,
  due: string,
  earned: number | null,
  possible: number,
  source: GradedAssignment['source'],
  gradescope?: number,
): GradedAssignment => ({
  id,
  title,
  course_id: COURSE_ID,
  category_id: category,
  points_possible: possible,
  points_earned: earned,
  due_date: due,
  assignment_type: null,
  notes: null,
  source,
  ...(gradescope ? { gradescope_assignment_url: `${GRADESCOPE}/${gradescope}` } : {}),
  curve_class_mean: null,
  curve_class_sd: null,
  curve_avg_target: null,
  curve_sd_delta: null,
});

const { psets, quizzes, midterms, final } = GRADES_CATEGORY;

/** The row the sync brings in. */
export const GRADES_NEW_ROW = work('ma242-exam-1', 'Exam 1', midterms, '2026-09-29', 96, 100, 'gradescope', 4410288);

/** The ungraded row the predictor tries a score on, and the score. */
export const GRADES_FINAL_ID = 'ma242-final-exam';
export const GRADES_FINAL_TRY = 95;

/** In the server's order (by due date). Problem set 6 is not out on
 *  Gradescope yet, so it is not here: the syllabus names the exams and the
 *  project, and Gradescope brings each problem set and quiz as it is
 *  published. */
const ASSIGNMENTS: GradedAssignment[] = [
  work('ma242-ps-1', 'Problem set 1', psets, '2026-09-08', 19, 20, 'gradescope', 4410201),
  work('ma242-quiz-1', 'Quiz 1', quizzes, '2026-09-10', 8, 10, 'gradescope', 4410211),
  work('ma242-ps-2', 'Problem set 2', psets, '2026-09-15', 18, 20, 'gradescope', 4410202),
  work('ma242-ps-3', 'Problem set 3', psets, '2026-09-22', 20, 20, 'gradescope', 4410203),
  work('ma242-quiz-2', 'Quiz 2', quizzes, '2026-09-24', 9, 10, 'gradescope', 4410212),
  work('ma242-quiz-3', 'Quiz 3', quizzes, '2026-10-01', 7, 10, 'gradescope', 4410213),
  work('ma242-ps-4', 'Problem set 4', psets, '2026-10-06', 14, 20, 'gradescope', 4410204),
  work('ma242-ps-5', 'Problem set 5', psets, '2026-10-13', 18, 20, 'gradescope', 4410205),
  work('ma242-quiz-4', 'Quiz 4', quizzes, '2026-10-15', 9, 10, 'gradescope', 4410214),
  work('ma242-exam-2', 'Exam 2', midterms, '2026-10-20', null, 100, 'syllabus'),
  work('ma242-final-project', 'Final project', final, '2026-12-04', null, 100, 'syllabus'),
  work(GRADES_FINAL_ID, 'Final exam', final, '2026-12-15', null, 100, 'syllabus'),
];

/** The gradebook before the sync. `percent` and `letter` are the server's
 *  (the recording works them out with the app's own projection, as the
 *  server does). */
export const GRADES_BEFORE: GradebookCourse = {
  course_id: COURSE_ID,
  course_code: 'MA 242',
  course_name: 'Linear Algebra',
  semester: 'Fall 2026',
  percent: null,
  letter: null,
  letter_scale: LETTER_SCALE,
  curve_mode: 'raw',
  curve_avg_target: null,
  curve_sd_delta: null,
  categories: CATEGORIES,
  assignments: ASSIGNMENTS,
  dropped_assignment_ids: ['ma242-ps-4'],
};

/** The gradebook after it: Exam 1 is in. */
export const GRADES_AFTER: GradebookCourse = {
  ...GRADES_BEFORE,
  assignments: [...ASSIGNMENTS, GRADES_NEW_ROW].sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? '')),
};

/** The course's Gradescope link, last synced on Wednesday evening, and the
 *  moment the recording syncs it (the Saturday morning). */
export const GRADES_LINK = {
  id: 'sample-gradescope-link',
  sapling_course_id: COURSE_ID,
  gradescope_course_id: '824461',
  last_synced_at: new Date(2026, 9, 14, 21, 12).toISOString(),
};
export const GRADES_SYNCED_AT = new Date(GUIDE_READ_ON.getTime() + 4 * 60 * 1000);
