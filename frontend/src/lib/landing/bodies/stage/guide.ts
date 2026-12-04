/**
 * The study guide the 'stage' body shows under its loop (components/
 * landing-v5/bodies/stage/StageIndex): the kit's sample guide for MA 242's
 * Exam 2 (lib/landing/guide), written on the stage's Saturday AFTER the
 * quiz, so it records Eigenvalues where that quiz left it, as Grow does: the
 * recorded run's (learning), or the visitor's own once they have submitted
 * a quiz (./story `growTarget`). The page's time only runs forward: Map on
 * Monday, the tutor on Wednesday, the quiz and Grow on Saturday, then this
 * guide, three days before the exam, as Grow's chip says. It gives
 * Eigenvalues the most room whatever its tier: the exam is about it.
 *
 * Formulas keep their spaces unbreakable, so a narrow reader never breaks
 * "det(A − λI) = 0" in the middle.
 */
import { tierFor } from '@/lib/graph/nodeStyle';
import { GUIDE_READ_ON, STRIP_GUIDE } from '@/lib/landing/guide';
import { THREAD_CONCEPT, THREAD_START_MASTERY } from '@/lib/landing/thread';
import type { GuideDetail } from '@/lib/studyGuide/types';
import { growTarget } from './story';

/** The day the guide is read: Saturday, Grow's day. */
export const STAGE_GUIDE_READ_ON = GUIDE_READ_ON;

/** Spaces inside a formula, made unbreakable. */
const keepWhole = (line: string) => line.replace(/\(([^)]*)\) = (\S+)/g, (_, inner: string, rhs: string) => `(${inner.replace(/ /g, ' ')}) = ${rhs}`);

/** The guide written after the quiz that left the thread concept where
 *  Grow shows it (`store`: the thread store's mastery). */
export function stageGuide(store: number): GuideDetail {
  const after = tierFor(growTarget(store));
  const sections = STRIP_GUIDE.content.sections.map((s) => (s.concept === THREAD_CONCEPT ? { ...s, tier: after } : s));
  return {
    ...STRIP_GUIDE,
    bars: sections.map(({ title, tier, weight }) => ({ title, tier, weight })),
    content: {
      ...STRIP_GUIDE.content,
      takeaways: STRIP_GUIDE.content.takeaways.map(keepWhole),
      sections,
    },
    mastery: Object.fromEntries(sections.map((s) => [s.concept ?? s.title, s.tier])),
  };
}

/** The guide after the recorded run, before the visitor has a quiz. */
export const STAGE_GUIDE: GuideDetail = stageGuide(THREAD_START_MASTERY);
