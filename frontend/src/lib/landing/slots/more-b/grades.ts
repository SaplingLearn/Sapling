/**
 * The tools tour's grades (slot `more`, variant b): MA 242's grade page on
 * the stage's Saturday, in the gradebook API's own shape (lib/types
 * GradebookCourse), with the syllabus's weights, the work graded so far,
 * Exam 2 and the final entered but not graded yet, and one hypothetical score
 * in the predictor: 44 of 50 on Exam 2, three days away. The current and predicted grades are the app's own arithmetic
 * (Gradebook/GradeProjector projectGrade), never typed in here.
 */
import { projectGrade } from '@/components/Gradebook/GradeProjector';
import type { HypotheticalScore } from '@/components/Gradebook/predictorRow';
import type { GradeCategory, GradebookCourse, GradedAssignment, LetterScaleTier } from '@/lib/types';
import { THREAD_COURSE_ID } from '@/lib/landing/thread';
import { TOUR_EXAM_2_ISO } from './calendar';

const SCALE: LetterScaleTier[] = [
  { letter: 'A', min: 93 },
  { letter: 'A-', min: 90 },
  { letter: 'B+', min: 87 },
  { letter: 'B', min: 83 },
  { letter: 'B-', min: 80 },
  { letter: 'C+', min: 77 },
  { letter: 'C', min: 73 },
  { letter: 'C-', min: 70 },
  { letter: 'D', min: 60 },
  { letter: 'F', min: 0 },
];

const category = (id: string, name: string, weight: number, sort_order: number, drop_lowest = 0): GradeCategory => ({
  id,
  name,
  weight,
  sort_order,
  drop_lowest,
});

const CATEGORIES: GradeCategory[] = [
  category('ps', 'Problem sets', 25, 0, 1),
  category('quiz', 'Quizzes', 15, 1),
  category('exam', 'Exams', 35, 2),
  category('final', 'Final exam', 25, 3),
];

const work = (id: string, title: string, category_id: string, earned: number | null, possible: number, due_date: string, assignment_type: string | null = null): GradedAssignment => ({
  id,
  title,
  course_id: THREAD_COURSE_ID,
  category_id,
  points_possible: possible,
  points_earned: earned,
  due_date,
  assignment_type,
  notes: null,
  source: 'syllabus',
  curve_class_mean: null,
  curve_class_sd: null,
  curve_avg_target: null,
  curve_sd_delta: null,
});

const ASSIGNMENTS: GradedAssignment[] = [
  work('ps1', 'Problem set 1', 'ps', 19, 20, '2026-09-09'),
  work('ps2', 'Problem set 2', 'ps', 18, 20, '2026-09-16'),
  work('ps3', 'Problem set 3', 'ps', 14, 20, '2026-09-23'),
  work('ps4', 'Problem set 4', 'ps', 19, 20, '2026-09-30'),
  work('ps5', 'Problem set 5', 'ps', 17, 20, '2026-10-07'),
  work('ps6', 'Problem set 6', 'ps', 18, 20, '2026-10-14'),
  work('q1', 'Quiz 1', 'quiz', 9, 10, '2026-09-18', 'quiz'),
  work('q2', 'Quiz 2', 'quiz', 7, 10, '2026-10-02', 'quiz'),
  work('exam1', 'Exam 1', 'exam', 41, 50, '2026-09-29', 'exam'),
  work('exam2', 'Exam 2', 'exam', null, 50, TOUR_EXAM_2_ISO, 'exam'),
  work('final', 'Final exam', 'final', null, 100, '2026-12-15', 'exam'),
];

const letterFor = (pct: number) => [...SCALE].sort((a, b) => b.min - a.min).find((t) => Math.round(pct * 1e4) / 1e4 >= t.min)?.letter ?? null;

const now = projectGrade(CATEGORIES, ASSIGNMENTS)?.current ?? null;

/** The course as the grade page receives it. */
export const TOUR_GRADES: GradebookCourse = {
  course_id: THREAD_COURSE_ID,
  course_code: 'MA 242',
  course_name: 'Linear Algebra',
  semester: 'Fall 2026',
  percent: now,
  letter: now === null ? null : letterFor(now),
  letter_scale: SCALE,
  curve_mode: 'raw',
  curve_avg_target: null,
  curve_sd_delta: null,
  categories: CATEGORIES,
  assignments: ASSIGNMENTS,
  dropped_assignment_ids: [],
};

/** The predictor's one hypothetical: 44 of 50 on Exam 2. */
export const TOUR_HYPOTHETICALS = new Map<string, HypotheticalScore>([
  ['exam2', { earned: 44, possible: 50, curveClassMean: null, curveClassSd: null }],
]);

/** The work as the predictor sees it: Exam 2 at its hypothetical score. */
export const TOUR_PREDICTED_ASSIGNMENTS: GradedAssignment[] = ASSIGNMENTS.map((a) => {
  const hyp = TOUR_HYPOTHETICALS.get(a.id);
  return hyp && a.points_earned === null ? { ...a, points_earned: hyp.earned, points_possible: hyp.possible } : a;
});

const predicted = projectGrade(CATEGORIES, TOUR_PREDICTED_ASSIGNMENTS)?.current ?? null;

/** The grade with Exam 2 at 44 of 50, and its letter. */
export const TOUR_PREDICTION = { percent: predicted, letter: predicted === null ? null : letterFor(predicted) } as const;

/** The work still to be graded, in the predictor's order. */
export const TOUR_UNGRADED = ASSIGNMENTS.filter((a) => a.points_earned === null);
