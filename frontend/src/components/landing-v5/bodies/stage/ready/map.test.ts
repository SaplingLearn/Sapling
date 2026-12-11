import { describe, expect, it } from 'vitest';
import { STAGE_GUIDE, stageGuide } from '@/lib/landing/bodies/stage/guide';
import { masteredOf } from './GuideLayer';
import { KEEP_SUFFIXES } from './MapLayer';

describe('exam ready: the map and the guide agree', () => {
  it('keeps exactly the four nodes the guide is cut from, in its order', () => {
    const concepts = STAGE_GUIDE.content.sections.map((s) => s.concept ?? s.title);
    expect(concepts).toHaveLength(KEEP_SUFFIXES.length);
    concepts.forEach((c, i) => expect(c.endsWith(KEEP_SUFFIXES[i])).toBe(true));
  });

  it('opens Vector spaces (the arc traveller, the last section) whatever the quiz did', () => {
    for (const store of [0.05, 0.31, 0.6, 0.95]) {
      const guide = stageGuide(store);
      expect(masteredOf(guide).section?.concept).toBe('Vector spaces');
      expect(masteredOf(guide).index).toBe(guide.content.sections.length - 1);
    }
  });
});
