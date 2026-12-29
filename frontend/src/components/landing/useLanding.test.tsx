// @vitest-environment jsdom
/**
 * The intro under reduced motion and in a browser-test build (#615): the
 * loader's counter and the tagline's scramble are script intervals, which the
 * stylesheet's reduced-motion reset cannot reach, so the hook parks both on
 * their last frame itself.
 */
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ScrambleStep } from './useLanding';

const mode = vi.hoisted(() => ({ test: false }));
vi.mock('@/lib/testMode', () => ({ get IS_TEST_MODE() { return mode.test; } }));

import { useLanding } from './useLanding';

const TAGLINE = 'Grow Your Knowledge';
const CASCADE: ScrambleStep[] = [{ slot: 2, text: TAGLINE, durationMs: 1200, delayMs: 200 }];
/** The overlay's hold, then the step's own delay. */
const SCRAMBLE_STARTS = 1900 + 200;

let reduced = false;
const tick = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });
const mount = () => renderHook(() => useLanding({ loadCounter: true, cascade: CASCADE }));

beforeEach(() => {
  vi.useFakeTimers();
  reduced = false;
  mode.test = false;
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('prefers-reduced-motion') && reduced }));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the intro with motion allowed', () => {
  it('counts up, then scrambles the tagline into place', () => {
    const { result } = mount();
    expect(result.current.state.loadPct).toBe(0);
    tick(62);
    expect(result.current.state.loadPct).toBeGreaterThan(0);
    expect(result.current.state.loadPct).toBeLessThan(100);
    tick(SCRAMBLE_STARTS - 62 + 60);
    expect(result.current.state.loadPct).toBe(100);
    expect(result.current.state.heroText2).toHaveLength(TAGLINE.length);
    expect(result.current.state.heroText2).not.toBe(TAGLINE);
    tick(1300);
    expect(result.current.state.heroText2).toBe(TAGLINE);
  });
});

describe.each([
  ['with reduced motion', () => { reduced = true; }],
  ['in a test build', () => { mode.test = true; }],
])('the intro %s', (_name, still) => {
  it('shows the counter full from the first frame and the tagline whole at once', () => {
    still();
    const { result } = mount();
    const seen = new Set<string>();
    expect(result.current.state.loadPct).toBe(100);
    for (let t = 0; t < 4000; t += 20) {
      tick(20);
      seen.add(`${result.current.state.loadPct}|${result.current.state.heroText2}`);
    }
    expect([...seen]).toEqual(['100|', `100|${TAGLINE}`]);
    expect(result.current.state.introGone).toBe(true);
  });
});

describe('the preference changing while the intro plays', () => {
  it('parks the counter where it ends', () => {
    const { result } = mount();
    tick(130);
    expect(result.current.state.loadPct).toBeLessThan(100);
    reduced = true;
    tick(62);
    expect(result.current.state.loadPct).toBe(100);
  });

  it('settles the tagline mid-scramble', () => {
    const { result } = mount();
    tick(SCRAMBLE_STARTS + 60);
    expect(result.current.state.heroText2).not.toBe(TAGLINE);
    reduced = true;
    tick(30);
    expect(result.current.state.heroText2).toBe(TAGLINE);
  });
});
