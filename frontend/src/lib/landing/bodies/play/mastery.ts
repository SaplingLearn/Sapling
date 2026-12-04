'use client';

/**
 * The 'play' workspace's mastery: where each concept it can quiz stands now,
 * in one small store the quiz writes and the graph reads, so an answer moves
 * that concept's node while the visitor watches. Module state, never saved;
 * the server and a fresh page start from the sample semester's own values.
 * (The kit's thread store holds Eigenvalues alone; this holds all three.)
 */
import { useSyncExternalStore } from 'react';
import type { GraphNode } from '@/lib/data';
import { MASTERY_PALETTE, tierFor, type MasteryTier } from '@/lib/graph/nodeStyle';
import { PLAY_CONCEPTS } from './concepts';

export type MasteryMap = ReadonlyMap<string, number>;

const START: MasteryMap = new Map(PLAY_CONCEPTS.map((c) => [c.id, c.startMastery]));
let current: MasteryMap = START;
const listeners = new Set<() => void>();

export const getMasteries = (): MasteryMap => current;

/** Moves concept `id` to `value` (0..1) and tells every reader. */
export function setMastery(id: string, value: number): void {
  const clamped = Math.min(1, Math.max(0, value));
  if (!START.has(id) || current.get(id) === clamped) return;
  current = new Map(current).set(id, clamped);
  listeners.forEach((l) => l());
}

/** Back to the sample semester's value: one concept, or all of them. */
export function resetMastery(id?: string): void {
  if (id === undefined) {
    current = START;
    listeners.forEach((l) => l());
    return;
  }
  setMastery(id, START.get(id) ?? 0);
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

/** Every quizzable concept's mastery now, re-rendering when one moves. */
export function useMasteries(): MasteryMap {
  return useSyncExternalStore(subscribe, getMasteries, () => START);
}

/** `nodes` with each quizzable concept at its mastery now, tiered by the
 *  app's own thresholds (lib/graph/nodeStyle). */
export function withMasteries(nodes: readonly GraphNode[], masteries: MasteryMap): GraphNode[] {
  return nodes.map((n) => {
    const value = masteries.get(n.id);
    return value === undefined ? n : { ...n, mastery_score: value, mastery_tier: tierFor(value) };
  });
}

/**
 * `nodes` with every course hub in the one hub colour (the act's brown, the
 * app's own MASTERY_PALETTE.hub). The legible graph's mastery mode keeps a
 * hub in its course's colour, and two of the sample semester's are a green
 * and a rust that read as Mastered and Struggling beside the key; on the
 * landing a hub is a course, never a tier.
 */
export function withNeutralHubs(nodes: readonly GraphNode[]): GraphNode[] {
  return nodes.map((n) => (n.is_subject_root ? { ...n, color: MASTERY_PALETTE.hub } : n));
}

const RANK: Record<MasteryTier, number> = { unexplored: 0, struggling: 1, learning: 2, mastered: 3 };

/**
 * One number for the quizzable concepts' tiers together (0..63): it changes
 * exactly when one of them changes tier. The graph refreshes a node's colour
 * only when its node set or its size changes, so the workspace adds this, in
 * thousandths of a pixel, to the graph's width (as the kit's GraphFrame does
 * for its one concept): a tier change re-merges the nodes where they stand.
 */
export function tierSignature(masteries: MasteryMap): number {
  return PLAY_CONCEPTS.reduce((sig, c, i) => sig + RANK[tierFor(masteries.get(c.id) ?? c.startMastery)] * 4 ** i, 0);
}

/**
 * A concept mark's fill for `tier`: the tier's own colour, the one the
 * graph's mastery mode fills the node with and the chip's dot shows, so the
 * three marks of one concept agree. ConceptNode shades a hex course colour
 * per node; this hands it the colour as rgb(), which it draws unshaded.
 */
export function markColor(tier: MasteryTier): string {
  const hex = MASTERY_PALETTE[tier];
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r} ${g} ${b})`;
}
