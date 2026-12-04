/**
 * The guide crop's space bar is the planner's, never typed in: the port of
 * backend/services/study_guides/plan.py `weights` gives the planner's own
 * answers, and the crop's bars are `weights(tiers)` on the sample semester's
 * tiers, the weakest concepts getting the most room.
 */
import { describe, expect, it } from 'vitest';
import { tierFor } from '@/lib/graph/nodeStyle';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import type { Tier } from '@/lib/studyGuide/types';
import { CROP_GUIDE, GUIDE_COURSE_ID, GUIDE_TIERS, TIER_ROOM, weights } from './guide';

describe('weights, as plan.py works them out', () => {
  it('answers what the planner answers', () => {
    // Worked by hand from plan.py: floor, then largest remainder, earlier first on a tie.
    expect(weights([])).toEqual([]);
    expect(weights(['learning'])).toEqual([100]);
    expect(weights(['mastered', 'learning', 'struggling', 'struggling'])).toEqual([7, 21, 36, 36]);
    expect(weights(['struggling', 'unexplored', 'learning', 'mastered'])).toEqual([42, 25, 25, 8]);
    expect(weights(['learning', 'learning', 'learning'])).toEqual([34, 33, 33]);
  });

  it('always sums to 100, none below 1, the weaker never smaller', () => {
    const all: Tier[] = ['struggling', 'learning', 'unexplored', 'mastered'];
    for (const a of all) for (const b of all) for (const c of all) {
      const tiers = [a, b, c, 'mastered', 'struggling'] as Tier[];
      const w = weights(tiers);
      expect(w.reduce((x, y) => x + y, 0)).toBe(100);
      for (const share of w) expect(share).toBeGreaterThanOrEqual(1);
      tiers.forEach((t, i) => tiers.forEach((u, j) => {
        if (TIER_ROOM[t] > TIER_ROOM[u]) expect(w[i]).toBeGreaterThanOrEqual(w[j]);
      }));
    }
  });
});

describe('the guide crop', () => {
  it('takes each tier from the sample graph', () => {
    CROP_GUIDE.content.sections.forEach((s, i) => {
      const node = SAMPLE_GRAPH.nodes.find((n) => n.id === `${GUIDE_COURSE_ID}:${s.concept}`);
      expect(node).toBeDefined();
      expect(s.tier).toBe(tierFor(node!.mastery_score));
      expect(GUIDE_TIERS[i]).toBe(s.tier);
    });
  });

  it('draws its bar as weights(tiers), the struggling concepts widest', () => {
    const { sections } = CROP_GUIDE.content;
    expect(sections.map((s) => s.weight)).toEqual(weights(sections.map((s) => s.tier)));
    expect(CROP_GUIDE.bars).toEqual(sections.map(({ title, tier, weight }) => ({ title, tier, weight })));
    expect(CROP_GUIDE.use_history).toBe(true);
    const widest = Math.max(...sections.map((s) => s.weight));
    expect(sections.some((s) => s.tier === 'struggling')).toBe(true);
    for (const s of sections) if (s.tier === 'struggling') expect(s.weight).toBe(widest);
    for (const s of sections) if (s.tier !== 'struggling') expect(s.weight).toBeLessThan(widest);
  });
});
