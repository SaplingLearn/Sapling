import { describe, expect, it } from 'vitest';
import { STRIP_GUIDE } from './guide';
import { stageGuide } from './bodies/stage/guide';
import { weights } from './planWeights';

describe('the planner’s space shares', () => {
  it('matches plan.py: by tier, summing to 100', () => {
    expect(weights(['learning', 'unexplored', 'learning', 'mastered'])).toEqual([30, 30, 30, 10]);
    expect(weights(['struggling', 'unexplored', 'learning', 'mastered'])).toEqual([42, 25, 25, 8]);
    expect(weights([])).toEqual([]);
  });

  it('the sample guides draw the bars the app would draw for their tiers', () => {
    for (const guide of [STRIP_GUIDE, stageGuide(0.95), stageGuide(0)]) {
      expect(guide.bars.map((b) => b.weight)).toEqual(weights(guide.bars.map((b) => b.tier)));
      expect(guide.content.sections.map((s) => s.weight)).toEqual(guide.bars.map((b) => b.weight));
    }
  });
});
