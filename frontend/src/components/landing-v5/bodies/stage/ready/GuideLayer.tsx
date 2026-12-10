'use client';

/**
 * The section's guide: the stage's guide for Exam 2 (lib/landing/bodies/
 * stage/guide: written after the quiz, Eigenvalues where Grow left it, its
 * room re-shared by tier as the app's planner shares it), its mastered
 * section (the arc's traveller), and the palette that makes a node and its
 * segment one colour. The page itself is GuideRecording.
 */
import { useMemo, type CSSProperties } from 'react';
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';
import { stageGuide } from '@/lib/landing/bodies/stage/guide';
import { useThreadMastery } from '@/lib/landing/thread';
import type { GuideDetail } from '@/lib/studyGuide/types';

/** The app's tier fills pointed at the graph's colours: one palette
 *  (copied from bodies/stage/stageGuideReader.tsx ONE_PALETTE). */
export const ONE_PALETTE = {
  '--state-mastery': MASTERY_PALETTE.mastered,
  '--state-progress': MASTERY_PALETTE.learning,
  '--state-struggle': MASTERY_PALETTE.struggling,
  '--state-neutral': MASTERY_PALETTE.unexplored,
} as CSSProperties;

/** The guide's mastered section: the arc's traveller, which drops alone
 *  into the narrow last segment of the space bar. The last one, so a quiz that masters
 *  Eigenvalues still sends Vector spaces (mastered in the sample from the
 *  start). */
export const masteredOf = (guide: GuideDetail) => {
  const tiers = guide.content.sections.map((s) => s.tier);
  const i = tiers.lastIndexOf('mastered');
  return { index: i, section: guide.content.sections[i] };
};

export function useStageGuide(): GuideDetail {
  const store = useThreadMastery();
  return useMemo(() => stageGuide(store), [store]);
}
