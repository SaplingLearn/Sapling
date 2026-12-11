// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { PIN_QUERY } from '../usePinnedLoop';
import { REEL_FRAME, REEL_HOLD, REEL_PEEK, StageReel } from './StageReel';
import { driftAt, HOLD_SPEED, stoodUp } from './useReel';

afterEach(cleanup);

/** PIN_QUERY with motion allowed, as the classes write it. */
const PINS = `[@media${PIN_QUERY.replace(/\s+/g, '').replace(/\)and\(/g, ')_and_(')}_and_(prefers-reduced-motion:no-preference)]`;
const classes = (list: string) => list.split(/\s+/).filter(Boolean);

describe('the reel’s hold', () => {
  it('holds on the windows the loop pins on, and nowhere else', () => {
    for (const part of [REEL_HOLD.block, REEL_HOLD.body, REEL_HOLD.slot, REEL_HOLD.frame, REEL_HOLD.squirrel]) {
      for (const cls of classes(part)) expect(cls.startsWith(`${PINS}:`)).toBe(true);
    }
    // No runway at all off a holding window: the page is its old height.
    expect(classes(REEL_HOLD.runway)).toEqual(['hidden', `${PINS}:block`, `${PINS}:h-[80vh]`]);
  });

  it('holds the statement and the frame together, centred in one window', () => {
    expect(classes(REEL_HOLD.block)).toEqual(expect.arrayContaining([`${PINS}:sticky`, `${PINS}:top-0`, `${PINS}:h-screen`]));
    expect(classes(REEL_HOLD.body)).toContain(`${PINS}:justify-center`);
    // The frame is as wide as a 3:2 frame can be in the room under the statement.
    expect(classes(REEL_HOLD.slot)).toContain(`${PINS}:[container-type:size]`);
    expect(classes(REEL_HOLD.frame)).toContain(`${PINS}:w-[min(100cqw,_150cqh)]`);
    render(<StageReel />);
    const held = screen.getByTestId('landing-reel-held');
    expect(held.contains(screen.getByRole('heading', { name: 'Your plan for today' }))).toBe(true);
    expect(held.contains(screen.getByTestId('squirrel-dashboard'))).toBe(true);
  });

  it('leaves the squirrel on the frame’s edge unclickable: it must not bounce there', () => {
    render(<StageReel />);
    expect(screen.getByTestId('squirrel-dashboard')).toHaveClass('pointer-events-none');
  });

  it('has an empty runway after the held block, inside the section', () => {
    render(<StageReel />);
    const runway = screen.getByTestId('landing-reel-hold');
    expect(runway.getAttribute('aria-hidden')).toBe('true');
    expect(runway.childElementCount).toBe(0);
    expect(runway.closest('section')?.id).toBe('dashboard');
    const block = screen.getByTestId('landing-reel-held').parentElement!;
    expect(block.nextElementSibling).toBe(runway);
  });
});

describe('the squirrel on the frame’s edge', () => {
  /** The squirrel's height off the hold, as its class writes it. */
  const tall = REEL_PEEK.squirrel.match(/^h-\[(clamp\(.+\))\]$/)?.[1];

  it('stands under the sentence, never in it, where the frame is narrow', () => {
    expect(tall).toBe('clamp(56px,_7.6vw,_116px)');
    // Under 640 px the squirrel is at its least, 56 px (7.6vw is under
    // 49 px there): the gap is that and 16 px.
    expect(classes(REEL_PEEK.gap)).toContain('max-sm:mt-18');
    expect(56 + 16).toBe(18 * 4);
    expect(7.6 * 6.4).toBeLessThan(56);
    // A short window (a phone held sideways): the squirrel's own height and 16 px.
    expect(classes(REEL_PEEK.gap)).toContain(`[@media(max-height:560px)]:mt-[calc(${tall}_+_16px)]`);
  });

  it('keeps the page’s own gap on a wide frame, and the hold’s on a holding window', () => {
    expect(classes(REEL_PEEK.gap)[0]).toBe('mt-[clamp(40px,_7vh,_72px)]');
    render(<StageReel />);
    const squirrel = screen.getByTestId('squirrel-dashboard');
    expect(squirrel).toHaveClass(REEL_PEEK.squirrel);
    for (const cls of classes(REEL_HOLD.squirrel)) expect(squirrel).toHaveClass(cls);
    const slot = squirrel.parentElement!.parentElement!;
    for (const cls of [...classes(REEL_PEEK.gap), ...classes(REEL_HOLD.slot)]) expect(slot).toHaveClass(cls);
  });
});

describe('the reel’s frame', () => {
  it('is a laptop’s 3:2, and stands taller only on a phone held upright, where the picture follows the pointer', () => {
    expect(classes(REEL_FRAME.shape)).toEqual(['aspect-[3/2]', 'max-sm:portrait:aspect-[3/4]']);
  });

  it('is never taller than 86% of the window it is read in', () => {
    // Width limits: 86svh of height at 3:4 is 64.5svh wide, at 3:2 129svh.
    expect(classes(REEL_FRAME.fits)).toEqual(['max-w-[129svh]', 'max-sm:portrait:max-w-[64.5svh]']);
    expect(64.5 * (4 / 3)).toBeCloseTo(86);
    expect(129 * (2 / 3)).toBeCloseTo(86);
  });

  it('centres the limited frame and leaves the hold’s own width alone', () => {
    render(<StageReel />);
    const frame = screen.getByTestId('squirrel-dashboard').parentElement!;
    expect(frame).toHaveClass('mx-auto');
    for (const cls of classes(REEL_FRAME.fits)) expect(frame).toHaveClass(cls);
    for (const cls of classes(REEL_HOLD.frame)) expect(frame).toHaveClass(cls);
  });
});

describe('the held pair’s drift', () => {
  const vh = 800;
  const runway = 640;
  // The runway's top is a window down as the block sticks, and at the
  // window's foot less its own height as the block lets go.
  const begins = vh;
  const ends = vh - runway;

  it('slows the page over the recording: it never stops', () => {
    expect(HOLD_SPEED).toBeGreaterThan(0.15);
    expect(HOLD_SPEED).toBeLessThan(0.5);
    // Each 100 px of scroll through the hold moves the pair by HOLD_SPEED of it.
    const step = driftAt(begins - 100, runway, vh) - driftAt(begins - 200, runway, vh);
    expect(step).toBeCloseTo(100 * HOLD_SPEED);
  });

  it('is centred half way, under centre as the hold begins and over it as it ends', () => {
    expect(driftAt((begins + ends) / 2, runway, vh)).toBeCloseTo(0);
    expect(driftAt(begins, runway, vh)).toBeCloseTo((runway * HOLD_SPEED) / 2);
    expect(driftAt(ends, runway, vh)).toBeCloseTo((-runway * HOLD_SPEED) / 2);
  });

  it('does not jump as the block sticks or lets go', () => {
    expect(driftAt(begins + 500, runway, vh)).toBe(driftAt(begins, runway, vh));
    expect(driftAt(ends - 500, runway, vh)).toBe(driftAt(ends, runway, vh));
  });

  it('is nothing where there is no runway', () => {
    expect(driftAt(300, 0, vh)).toBe(0);
  });
});

describe('the frame standing up', () => {
  const vh = 800;

  it('held, is upright as the hold begins', () => {
    expect(stoodUp(vh, 400, 0)).toBe(1);
    expect(stoodUp(vh, 900, vh)).toBe(0);
    const part = stoodUp(vh, 700, 0.3 * vh);
    expect(part).toBeGreaterThan(0);
    expect(part).toBeLessThan(1);
  });

  it('not held, is upright with its top 15% down the window', () => {
    expect(stoodUp(vh, 0.15 * vh, null)).toBe(1);
    expect(stoodUp(vh, vh, null)).toBe(0);
  });
});
