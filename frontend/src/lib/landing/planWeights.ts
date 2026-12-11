/**
 * How the app's study-guide planner shares a guide's space between its
 * sections, ported so the landing's sample guides draw the bars the app
 * would: backend/services/study_guides/plan.py `weights` with history on
 * (the default, models/study_guide.py `use_history=True`). TIER_ROOM:
 * struggling 5, learning 3, unexplored 3, mastered 1; whole shares by
 * largest remainder, earlier sections first on a tie, summing to 100, none
 * below 1.
 */
import type { Tier } from '@/lib/studyGuide/types';

/** plan.py TIER_ROOM: the weaker the concept, the more space. */
export const TIER_ROOM: Record<Tier, number> = { struggling: 5, learning: 3, unexplored: 3, mastered: 1 };

/** plan.py `weights`: whole shares that sum to exactly 100, none below 1. */
export function weights(tiers: readonly Tier[]): number[] {
  if (tiers.length === 0) return [];
  const room = tiers.map((t) => TIER_ROOM[t]);
  const total = room.reduce((a, b) => a + b, 0);
  const shares = room.map((r) => Math.floor((100 * r) / total));
  // Array.prototype.sort is stable, as Python's sorted is.
  const byRemainder = room.map((_, i) => i).sort((a, b) => ((100 * room[b]) % total) - ((100 * room[a]) % total));
  const left = 100 - shares.reduce((a, b) => a + b, 0);
  for (const i of byRemainder.slice(0, left)) shares[i] += 1;
  shares.forEach((share, i) => {
    if (share === 0) {
      shares[shares.indexOf(Math.max(...shares))] -= 1;
      shares[i] = 1;
    }
  });
  return shares;
}

/** Sections with their weights re-worked from their tiers. */
export function weighed<S extends { tier: Tier; weight: number }>(sections: readonly S[]): S[] {
  const shares = weights(sections.map((s) => s.tier));
  return sections.map((s, i) => ({ ...s, weight: shares[i] }));
}
