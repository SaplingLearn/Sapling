/**
 * The grades pane's course: MA 242 in the gradebook's own shapes (lib/types
 * GradeCategory, GradedAssignment), weighted as a syllabus weights it, on
 * the stage's Saturday: Problem set 6 is back; Exam 2 (the Tuesday after)
 * and the final are still to come. The app's own projection
 * (Gradebook/GradeProjector projectGrade) makes it 82.9%, a B, so far, on
 * the course's own scale (GRADE_SCALE). Nothing here is fetched.
 */
import type { HypotheticalScore } from '@/components/Gradebook/predictorRow';
import type { GradeCategory, GradedAssignment, LetterScaleTier } from '@/lib/types';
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
  work('ps1', 'PS 1', 'problem-sets', 10, 9, '2026-09-09'),
  work('ps2', 'PS 2', 'problem-sets', 10, 10, '2026-09-16'),
  work('ps3', 'PS 3', 'problem-sets', 10, 8, '2026-09-23'),
  work('ps4', 'PS 4', 'problem-sets', 10, 9, '2026-09-30'),
  work('ps5', 'PS 5', 'problem-sets', 10, 7, '2026-10-07'),
  work('ps6', 'PS 6', 'problem-sets', 10, 9, '2026-10-14'),
  work('quiz1', 'Quiz 1', 'quizzes', 10, 8, '2026-09-18'),
  work('quiz2', 'Quiz 2', 'quizzes', 10, 7, '2026-09-25'),
  work('quiz3', 'Quiz 3', 'quizzes', 10, 9, '2026-10-08'),
  work('exam1', 'Exam 1', 'exam-1', 100, 78, '2026-09-29'),
  work('exam2', 'Exam 2', 'exam-2', 100, null, EXAM_2_ISO),
  work('final', 'Final exam', 'final', 150, null, '2026-12-15'),
];

/** What the predictor lists, as the gradebook does: the work not graded
 *  yet, in due order (Exam 2 first). */
export const UNGRADED: GradedAssignment[] = GRADE_ASSIGNMENTS.filter((a) => a.points_earned === null).sort((a, b) =>
  (a.due_date ?? '').localeCompare(b.due_date ?? ''),
);

const score = (earned: number, possible: number): HypotheticalScore => ({ earned, possible, curveClassMean: null, curveClassSd: null });

/** The scores the pane's predictor starts on, so its sliders and its bar
 *  agree from the first frame (the app's predictor starts each slider at
 *  half marks without counting it until it is moved): 88 on Exam 2 and
 *  126 of 150 on the final, a B. Reset All returns to these. */
export const STARTING_SCORES: ReadonlyMap<string, HypotheticalScore> = new Map([
  ['ma242-exam2', score(88, 100)],
  ['ma242-final', score(126, 150)],
]);

/** MA 242's syllabus scale: whole letters (A from 90, B from 80, C from 70,
 *  D from 60). The composition bar marks each letter at the lowest score
 *  its scale gives that letter, so with whole letters the B it names and
 *  the B tick it draws are the same line. (With plus and minus tiers the
 *  app marks B at B+'s minimum, so 84.2% "B" sits left of its own B tick:
 *  an app bug, Course.tsx majorTicks, left to the app.) */
export const GRADE_SCALE: LetterScaleTier[] = [
  { letter: 'A', min: 90 },
  { letter: 'B', min: 80 },
  { letter: 'C', min: 70 },
  { letter: 'D', min: 60 },
  { letter: 'F', min: 0 },
];

/** The letter the scale gives a percentage (4 dp, as the app rounds). */
export const letterFor = (pct: number) =>
  GRADE_SCALE.find((t) => Math.round(pct * 1e4) / 1e4 >= t.min)?.letter ?? 'F';

/** The course's work with the predictor's scores in place of the missing
 *  ones (the course screen's augmentedAssignments, without a curve). */
export function withScores(hyp: ReadonlyMap<string, HypotheticalScore>): GradedAssignment[] {
  return GRADE_ASSIGNMENTS.map((a) => {
    const h = hyp.get(a.id);
    if (a.points_earned !== null || !h) return a;
    return { ...a, points_earned: h.earned, points_possible: h.possible > 0 ? h.possible : a.points_possible };
  });
}

export const GRADES_SUMMARY =
  'MA 242’s grade by its syllabus weights, predicted at 84.2%, a B, with 88 on Exam 2 and 126 of 150 on the final; move either score and the grade follows. Nothing is saved.';
