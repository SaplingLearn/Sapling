// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { TIER_LABEL } from '@/lib/mastery';
import { XTIER, XTIER_LABEL } from './course';
import { currentLook, setLandingLook, tierColor, tierHex, tierLabel } from './look';

describe('landing looks', () => {
  it('cool keeps the landing palette and words', () => {
    expect(tierColor('learning', 'cool')).toBe(XTIER.learning);
    expect(tierLabel('learning', 'cool')).toBe(XTIER_LABEL.learning);
  });

  it("warm uses the app's mastery tokens and words", () => {
    expect(tierColor('learning', 'warm')).toBe('var(--state-progress)');
    expect(tierLabel('learning', 'warm')).toBe(TIER_LABEL.learning);
    expect(tierLabel('struggling', 'warm')).toBe('Needs work');
  });

  it('switching hands the canvases hex in the new look, and remembers it', () => {
    setLandingLook('warm');
    expect(currentLook()).toBe('warm');
    expect(tierHex('learning')).toMatch(/^#[0-9a-f]{6}$/i);
    expect(tierHex('learning')).not.toBe(XTIER.learning);
    expect(window.localStorage.getItem('sapling.landingLook')).toBe('warm');

    setLandingLook('cool');
    expect(tierHex('learning')).toBe(XTIER.learning);
  });
});
