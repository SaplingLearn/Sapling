/**
 * The arithmetic the course gradebook screen (components/screens/Gradebook/
 * Course) does between its pieces, for the Grades recording: the course's
 * grade and letter (the server's, worked out with the app's own projection),
 * and the predictor's what-if grade from the scores tried. Raw grades only:
 * the sample course has no curve.
 *
 * Pure, so the story's numbers are tested without a page.
 */
import { projectGrade } from '@/components/Gradebook/GradeProjector';
import type { HypotheticalScore } from '@/components/Gradebook/predictorRow';
import type { GradebookCourse, GradedAssignment, LetterScaleTier } from '@/lib/types';

/** The letter for `pct` on `scale`, rounded as the screen rounds it. */
export function letterFor(scale: LetterScaleTier[] | null, pct: number): string | null {
  const rounded = Math.round(pct * 1e4) / 1e4;
  return [...(scale ?? [])].sort((a, b) => b.min - a.min).find((t) => rounded >= t.min)?.letter ?? null;
}

/** The course with its grade filled in, as the server sends it. */
export function graded(course: GradebookCourse): GradebookCourse {
  const percent = projectGrade(course.categories, course.assignments)?.current ?? null;
  return { ...course, percent, letter: percent === null ? null : letterFor(course.letter_scale, percent) };
}

/** The assignments with the scores tried on the ungraded ones (the screen's
 *  `augmentedAssignments`, raw). */
export function tried(course: GradebookCourse, hypotheticals: Map<string, HypotheticalScore>): GradedAssignment[] {
  return course.assignments.map((a) => {
    const hyp = hypotheticals.get(a.id);
    if (a.points_earned !== null || !hyp) return a;
    return { ...a, points_earned: hyp.earned, points_possible: hyp.possible > 0 ? hyp.possible : a.points_possible };
  });
}

export interface Prediction {
  percent: number;
  letter: string | null;
  assignments: GradedAssignment[];
}

/** The predicted grade once a score is tried; null before. */
export function predict(course: GradebookCourse, hypotheticals: Map<string, HypotheticalScore>): Prediction | null {
  if (hypotheticals.size === 0) return null;
  const assignments = tried(course, hypotheticals);
  const percent = projectGrade(course.categories, assignments)?.current;
  if (percent === undefined) return null;
  return { percent, letter: letterFor(course.letter_scale, percent), assignments };
}
