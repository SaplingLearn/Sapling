/**
 * The section's own words (everything else on screen is the app's). At most
 * 19 marketing words on screen at once: the statement (4), one label (2) and
 * the sentence (13); the wide layout's two steps (4) are one more.
 */

export const STATEMENT = 'Ready for Exam 2.';

/** The label slot, in order: what the frame is showing. */
export const LABELS = ['Your map', 'Study guide'] as const;

export const SENTENCE_TEXT = 'Your study guide is cut from your map. Mastered topics get one line.';

/** For a screen reader, after the statement: the picture, said once. */
export const PICTURE_SUMMARY =
  'Sample data. MA 242’s map, where Eigenvalues, Diagonalization, Determinants and Vector spaces become the Exam 2 study guide’s sections, sized by mastery.';

/** Days to Exam 2 on the guide's day (the Stage's last chip). */
export const EXAM_DAYS = 3;
