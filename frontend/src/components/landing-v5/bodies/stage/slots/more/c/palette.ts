/**
 * One mastery palette for every crop that shows tiers: the app's tier
 * fills (--state-*, which the study guide's space bar and the notetaker's
 * linked concepts both read) pointed at the graph's mastery colours, so
 * "Learning" is one colour across the section and the graph above it.
 */
import type { CSSProperties } from 'react';
import { MASTERY_PALETTE } from '@/lib/graph/nodeStyle';

export const ONE_PALETTE = {
  '--state-mastery': MASTERY_PALETTE.mastered,
  '--state-progress': MASTERY_PALETTE.learning,
  '--state-struggle': MASTERY_PALETTE.struggling,
  '--state-neutral': MASTERY_PALETTE.unexplored,
} as CSSProperties;
