/**
 * The picture on each feature card (StageFeatures), one file per feature in
 * ./art, on the sample semester's MA 242, the week before Exam 2. Each is a
 * recording of the app's own screen for that tool on sample data, played by
 * the shared engine in ./art/recording the way the study guide's reader is
 * (ready/GuideRecording): the real components, scripted presses, the page
 * scrolled from shot to shot (owner, 2026-12-09: every card as deep as the
 * study guide's). It plays while its card is at the front of a deck on
 * screen with motion allowed; otherwise it stands at a still frame.
 *
 * Every recording is decoration to a screen reader; its card's well carries
 * one sentence saying what it shows (features.ts `picture`).
 */
import type { ReactNode } from 'react';
import { Calendar } from './art/Calendar';
import { Flashcards } from './art/Flashcards';
import { Grades } from './art/Grades';
import { Guide } from './art/Guide';
import { Notes } from './art/Notes';
import { Quiz } from './art/Quiz';
import { Tree } from './art/Tree';
import { Tutor } from './art/Tutor';
import type { FeatureId } from './features';

const ART: Record<FeatureId, (props: { playing: boolean }) => ReactNode> = {
  tutor: Tutor,
  quiz: Quiz,
  flashcards: Flashcards,
  guide: Guide,
  notes: Notes,
  calendar: Calendar,
  grades: Grades,
  tree: Tree,
};

/** The feature's picture. `playing`: its card is at the front of a deck
 *  that is on screen (the CSS pictures read that off the card itself; the
 *  study guide's recording is told). */
export function FeatureArt({ id, playing }: { id: FeatureId; playing: boolean }) {
  const Art = ART[id];
  return <Art playing={playing} />;
}
