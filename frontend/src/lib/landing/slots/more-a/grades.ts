/**
 * The grades pane's course: MA 242 in the gradebook's own shapes (lib/types
 * GradeCategory, GradedAssignment), weighted as a syllabus weights it, on
 * the stage's Saturday: Problem set 6 is back; Exam 2 (the Tuesday after)
 * and the final are still to come. The app's own projection
 * (Gradebook/GradeProjector projectGrade) makes it 82.9%, a B-, so far.
 * Nothing here is fetched.
 */
import type { GradeCategory, GradedAssignment } from '@/lib/types';
import { EXAM_2_ISO, MA242 } from './semester';

const category = (id: string, name: string, weight: number, sort_order: number, drop_lowest = 0): GradeCategory => ({
  id: `ma242-${id}`, name, weight, sort_order, drop_lowest,
});

export const GRADE_CATEGORIES: GradeCategory[] = [
  category('problem-sets', 'Problem sets', 20, 0, 1),
  category('quizzes', 'Quizzes', 15, 1),
  category('exam-1', 'Exam 1', 20, 2),
  category('exam-2', 'Exam 2', 20, 3),
  category('final', 'Final exam', 25, 4),
];

const work = (id: string, title: string, cat: string, possible: number, earned: number | null, due: string): GradedAssignment => ({
  id: `ma242-${id}`,
  title,
  course_id: MA242.course_id,
  category_id: `ma242-${cat}`,
  points_possible: possible,
  points_earned: earned,
  due_date: due,
  assignment_type: null,
  notes: null,
  source: 'syllabus',
  curve_class_mean: null,
  curve_class_sd: null,
  curve_avg_target: null,
  curve_sd_delta: null,
});

export const GRADE_ASSIGNMENTS: GradedAssignment[] = [
  work('ps1', 'Problem set 1', 'problem-sets', 10, 9, '2026-09-09'),
  work('ps2', 'Problem set 2', 'problem-sets', 10, 10, '2026-09-16'),
  work('ps3', 'Problem set 3', 'problem-sets', 10, 8, '2026-09-23'),
  work('ps4', 'Problem set 4', 'problem-sets', 10, 9, '2026-09-30'),
  work('ps5', 'Problem set 5', 'problem-sets', 10, 7, '2026-10-07'),
  work('ps6', 'Problem set 6', 'problem-sets', 10, 9, '2026-10-14'),
  work('quiz1', 'Quiz 1', 'quizzes', 10, 8, '2026-09-18'),
  work('quiz2', 'Quiz 2', 'quizzes', 10, 7, '2026-09-25'),
  work('quiz3', 'Quiz 3', 'quizzes', 10, 9, '2026-10-09'),
  work('exam1', 'Exam 1', 'exam-1', 100, 78, '2026-09-29'),
  work('exam2', 'Exam 2', 'exam-2', 100, null, EXAM_2_ISO),
  work('final', 'Final exam', 'final', 150, null, '2026-12-15'),
];

/** What the predictor lists, as the gradebook does: the work not graded
 *  yet, in due order (Exam 2 first). */
export const UNGRADED: GradedAssignment[] = GRADE_ASSIGNMENTS.filter((a) => a.points_earned === null).sort((a, b) =>
  (a.due_date ?? '').localeCompare(b.due_date ?? ''),
);

export const GRADES_SUMMARY =
  'MA 242’s grade so far, 82.9%, a B minus, by its syllabus weights, and the grade predictor: set a score for Exam 2 or the final to see the grade it makes. Nothing is saved.';
