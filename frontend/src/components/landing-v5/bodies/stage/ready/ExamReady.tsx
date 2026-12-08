'use client';

/**
 * "A study guide for every exam" as a transformation the page already taught: the map
 * turning into the study guide. The Stage ended on Eigenvalues
 * growing before Exam 2; this section shows where the study guide comes
 * from, in the graph's own language. MA 242's map is on screen, Eigenvalues in the
 * colour the quiz left it. Everything that is not in the Exam 2 study guide
 * fades. The guide's four concepts travel down and each node opens into its
 * segment of the guide's real space bar, colour for colour, its room set by
 * mastery (the app's planner: the mastered section is the narrow one). The
 * bar, with each segment's name and tier under it and the guide's caption,
 * then settles in the middle of the frame, where the section ends.
 *
 * Grades are not here: grades never follow mastery, so hanging them off the
 * mastery bar would claim a link the app does not have.
 *
 * Pinned and scrubbed by the scroll (Pinned, useScene, scene): every
 * frame is a function of how far the page has scrolled, so it plays
 * backwards on the way up. Reduced motion, or a window too short to pin,
 * gets the end state, still (Still).
 *
 * From 1024 px the words are a header across the page and the picture runs
 * the page’s width under it; under 1024 px the words stack over the frame.
 */
import { Pinned } from './Pinned';
import { Still } from './Still';
import { useMode } from './useMode';

export function ExamReady() {
  const mode = useMode();
  if (mode === 'still') return <Still wide />;
  return <Pinned key={mode} phone={mode === 'phone'} wide />;
}
