/**
 * Temporary comparison harness: the bodies below the hero being compared,
 * in picker order (`/?body=<key>`; bodies/LandingBody switches them). Each
 * one is a whole page from the end of the hero to the footer, built from the
 * kit (components/landing-v5/kit). 'now' is the shipped stacked page,
 * unchanged, as the baseline. When one is chosen, it replaces StackSections
 * and this folder's harness goes.
 */
export type { BodyProps } from '../kit/types';

export type BodyKey = 'now' | 'thread' | 'stage' | 'week' | 'play' | 'kit';

export interface BodyEntry {
  key: BodyKey;
  /** The picker's label. */
  name: string;
  /** The one axis the body moves, as the picker's tooltip. */
  axis: string;
}

export const BODIES: readonly BodyEntry[] = [
  { key: 'now', name: 'Now', axis: 'Baseline: the current stacked page, unchanged' },
  { key: 'thread', name: 'Thread', axis: 'Story: one concept, Eigenvalues, followed through graph, tutor and quiz' },
  { key: 'stage', name: 'Stage', axis: 'Structure: one frame that stays while the loop plays through it' },
  { key: 'week', name: 'Week', axis: 'Time: a student’s week with Sapling, one day at a time' },
  { key: 'play', name: 'Play', axis: 'Interaction: the visitor uses each piece, with few words between' },
];

export const DEFAULT_BODY: BodyKey = 'now';

/** The kit's specimen page (kit/Specimen): every kit piece once, for the
 *  design agents and their critics. Reachable at `?body=kit`, never listed
 *  in the picker. */
export const SPECIMEN_KEY = 'kit' as const;

export const isBodyKey = (v: string | null | undefined): v is BodyKey => v === SPECIMEN_KEY || BODIES.some((b) => b.key === v);
