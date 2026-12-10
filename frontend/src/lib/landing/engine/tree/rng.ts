/*
 * The tree's own random numbers. Every random choice that shapes the tree
 * (the engine's branching, its leaves and flowers) is drawn from the stream
 * of the engine being built or updated, so two engines given the same seed
 * and the same steps grow the same tree. The scene grows one ahead of the
 * visitor's (growth.ts) to know where the camera will end before it starts.
 *
 * Nothing else draws from it: the ground, the floating dots and the plants
 * keep the page's own random numbers (testMode's seam).
 */
import { random as pageRandom } from '@/lib/testMode';

export type Random = () => number;

/** The page's own random numbers. */
export { pageRandom };

let source: Random = pageRandom;

/** A random number from the stream of the engine being built or updated
 *  (the page's own outside one). */
export const random: Random = () => source();

/** Runs `fn` with `rng` as the tree's stream. */
export function withRandom<T>(rng: Random, fn: () => T): T {
  const was = source;
  source = rng;
  try {
    return fn();
  } finally {
    source = was;
  }
}

/** A seeded stream (mulberry32): the same seed, the same numbers. */
export function seededRandom(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A new seed, from the page's random numbers (a fixed sequence under test
 *  mode, so a test build still draws one tree). */
export const newSeed = (): number => Math.floor(pageRandom() * 4294967296);
