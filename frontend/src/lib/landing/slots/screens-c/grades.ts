/**
 * MA 242's gradebook for the screens rail (variant c), as the gradebook API
 * returns it (lib/types GradeCategory, GradedAssignment): the syllabus's
 * weights (problem sets 25%, two midterms 40%, final 35%, the lowest problem
 * set dropped) and the sample student's scores on the stage's Saturday,
 * five problem sets and Exam 1 graded. The projector (Gradebook/
 * GradeProjector) does every sum: what is banked, what is still reachable,
 * and the average the rest needs for the next letter. On a phone the tile
 * shows the gradebook's course card instead, its percent the projector's.
 */
import { projectGrade } from '@/components/Gradebook/GradeProjector';
import type { GradebookCourseSummary, GradeCategory, GradedAssignment } from '@/lib/types';
import { THREAD_COURSE_CODE, THREAD_COURSE_ID } from '@/lib/landing/thread';

const category = (id: string, name: string, weight: number, sort_order: number, drop_lowest = 0): GradeCategory => ({
  id,
  name,
  weight,
  sort_order,
  drop_lowest,
});

export const GRADE_CATEGORIES: readonly GradeCategory[] = [
  category('psets', 'Problem sets', 25, 0, 1),
  category('midterms', 'Midterms', 40, 1),
  category('final', 'Final', 35, 2),
];

const item = (id: string, title: string, category_id: string, points_possible: number, points_earned: number | null): GradedAssignment => ({
  id,
  title,
  course_id: THREAD_COURSE_ID,
  category_id,
  points_possible,
  points_earned,
  due_date: null,
  assignment_type: category_id === 'psets' ? 'homework' : 'exam',
  notes: null,
  source: 'syllabus',
  curve_class_mean: null,
  curve_class_sd: null,
  curve_avg_target: null,
  curve_sd_delta: null,
});

/** Problem sets 1 to 5 scored out of 20; 6 handed in, not yet back. */
const PSET_SCORES = [18, 19, 17, 20, 16];

export const GRADED_ASSIGNMENTS: readonly GradedAssignment[] = [
  ...Array.from({ length: 10 }, (_, i) => item(`ps${i + 1}`, `Problem set ${i + 1}`, 'psets', 20, PSET_SCORES[i] ?? null)),
  item('exam1', 'Exam 1', 'midterms', 100, 84),
  item('exam2', 'Exam 2', 'midterms', 100, null),
  item('final', 'Final exam', 'final', 100, null),
];

const projection = projectGrade([...GRADE_CATEGORIES], [...GRADED_ASSIGNMENTS]);

/** MA 242 on the gradebook's home, as the summary API returns it: the
 *  projector's current percent, its letter on the default scale (87+ is a
 *  B plus), and how many of the course's assignments are graded. */
export const GRADE_SUMMARY: GradebookCourseSummary = {
  course_id: THREAD_COURSE_ID,
  course_code: THREAD_COURSE_CODE,
  course_name: 'Linear Algebra',
  semester: 'Spring 2027',
  percent: projection ? Math.round(projection.current * 10) / 10 : null,
  letter: 'B+',
  graded_count: GRADED_ASSIGNMENTS.filter((a) => a.points_earned !== null).length,
  total_count: GRADED_ASSIGNMENTS.length,
};
