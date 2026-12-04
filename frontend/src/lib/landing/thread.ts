'use client';

/**
 * The thread concept: the one concept the landing page follows around the
 * study loop, Eigenvalues in MA 242 of the sample semester (sampleCourse).
 * The graph shows it struggling, the tutor teaches it, the quiz tests it.
 *
 * Its mastery lives in one tiny store, so an answer in the quiz moves the
 * same concept on the graph: scroll back up and the graph shows it where the
 * quiz left it. The store is the page's alone (module state, never saved);
 * the server and a fresh page start from the sample semester's own value.
 */
import { useSyncExternalStore } from 'react';
import { paletteFor, type GraphNode } from '@/lib/data';
import { tierFor } from '@/lib/graph/nodeStyle';
import { SAMPLE_GRAPH } from './sampleCourse';

export const THREAD_COURSE_ID = 'sample-ma242';
/** The graph node's id: every thread fixture names the concept by it. */
export const THREAD_CONCEPT_ID = `${THREAD_COURSE_ID}:Eigenvalues`;

const node = SAMPLE_GRAPH.nodes.find((n) => n.id === THREAD_CONCEPT_ID);
if (!node) throw new Error(`The sample semester has no ${THREAD_CONCEPT_ID}`);

/** As the graph names it, and its course's code and colour. */
export const THREAD_CONCEPT = node.name;
export const THREAD_COURSE_CODE = 'MA 242';
export const THREAD_COURSE_COLOR = paletteFor(THREAD_COURSE_ID);
/** Where the sample semester has it (0.31, struggling). */
export const THREAD_START_MASTERY = node.mastery_score;

let mastery = THREAD_START_MASTERY;
const listeners = new Set<() => void>();

export function getThreadMastery(): number {
  return mastery;
}

/** Moves the concept (0..1) and tells every reader. */
export function setThreadMastery(next: number): void {
  const clamped = Math.min(1, Math.max(0, next));
  if (clamped === mastery) return;
  mastery = clamped;
  listeners.forEach((l) => l());
}

export function resetThreadMastery(): void {
  setThreadMastery(THREAD_START_MASTERY);
}

export function subscribeThreadMastery(onChange: () => void): () => void {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

const serverMastery = () => THREAD_START_MASTERY;

/** The thread concept's mastery now (0..1), re-rendering when it moves. */
export function useThreadMastery(): number {
  return useSyncExternalStore(subscribeThreadMastery, getThreadMastery, serverMastery);
}

/** `nodes` with the thread concept at `value`, its tier by the app's own
 *  thresholds (lib/graph/nodeStyle). The rest are returned as they are. */
export function withThreadMastery(nodes: readonly GraphNode[], value: number): GraphNode[] {
  return nodes.map((n) => (n.id === THREAD_CONCEPT_ID ? { ...n, mastery_score: value, mastery_tier: tierFor(value) } : n));
}
