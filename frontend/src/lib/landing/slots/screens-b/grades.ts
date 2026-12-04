/**
 * The desk's gradebook (screens variant b): MA 242 in the sample semester on
 * the stage's Saturday, in the gradebook API's own shapes (lib/types
 * GradeCategory, GradedAssignment), for the app's GradeProjector. The
 * weights are the syllabus's (the library's "MA 242 syllabus" says the same);
 * what is graded so far is everything due before Exam 2 except the problem
 * set handed in on Wednesday. The projector computes the rest (now, the
 * floor, the ceiling and what the next letter needs) by its own rule.
 */
import type { GradeCategory, GradedAssignment } from '@/lib/types';
import { THREAD_COURSE_ID } from '@/lib/landing/thread';

const category = (id: string, name: string, weight: number, sort_order: number, drop_lowest = 0): GradeCategory => ({
  id,
  name,
  weight,
  sort_order,
  drop_lowest,
});

export const DESK_CATEGORIES: GradeCategory[] = [
  category('psets', 'Problem sets', 25, 0, 1),
  category('quizzes', 'Quizzes', 15, 1),
  category('exams', 'Exams', 60, 2),
];

const item = (id: string, title: string, category_id: string, points_possible: number, points_earned: number | null, due_date: string): GradedAssignment => ({
  id,
  title,
  course_id: THREAD_COURSE_ID,
  category_id,
  points_possible,
  points_earned,
  due_date,
  assignment_type: category_id === 'exams' ? 'exam' : category_id === 'quizzes' ? 'quiz' : 'homework',
  notes: null,
  source: 'syllabus',
  curve_class_mean: null,
  curve_class_sd: null,
  curve_avg_target: null,
  curve_sd_delta: null,
});

export const DESK_ASSIGNMENTS: GradedAssignment[] = [
  item('ps1', 'Problem set 1', 'psets', 20, 18, '2026-09-09'),
  item('ps2', 'Problem set 2', 'psets', 20, 19, '2026-09-16'),
  item('ps3', 'Problem set 3', 'psets', 20, 15, '2026-09-23'),
  item('ps4', 'Problem set 4', 'psets', 20, 20, '2026-09-30'),
  item('ps5', 'Problem set 5', 'psets', 20, 17, '2026-10-07'),
  item('ps6', 'Problem set 6', 'psets', 20, null, '2026-10-14'),
  item('ps7', 'Problem set 7', 'psets', 20, null, '2026-10-28'),
  item('quiz1', 'Quiz 1', 'quizzes', 10, 9, '2026-09-18'),
  item('quiz2', 'Quiz 2', 'quizzes', 10, 8, '2026-10-02'),
  item('quiz3', 'Quiz 3', 'quizzes', 10, null, '2026-10-30'),
  item('exam1', 'Exam 1', 'exams', 100, 82, '2026-09-29'),
  item('exam2', 'Exam 2', 'exams', 100, null, '2026-10-20'),
  item('final', 'Final exam', 'exams', 100, null, '2026-12-15'),
];
