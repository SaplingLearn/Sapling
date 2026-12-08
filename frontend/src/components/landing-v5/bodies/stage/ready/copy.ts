/**
 * The section's own words (everything else on screen is the app's). At most
 * 18 marketing words on screen at once: the statement (5), one label (2) and
 * the sentence (11); the wide layout's two steps (4) are one more.
 */

export const STATEMENT = 'Map in, study guide out';

/** The label slot, in order: what the frame is showing. */
export const LABELS = ['Your map', 'Study guide'] as const;

export const SENTENCE_TEXT = 'Weak topics get a page and mastered ones get a line';

/** For a screen reader, after the statement: the picture, said once. */
export const PICTURE_SUMMARY =
  'Sample data. MA 242’s map, where Eigenvalues, Diagonalization, Determinants and Vector spaces become the Exam 2 study guide’s sections, sized by mastery.';
