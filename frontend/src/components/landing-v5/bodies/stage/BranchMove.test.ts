import { describe, expect, it } from 'vitest';
import { BRANCH_AT, CARD_ROOM, branchCamera, branchLine, cardGap } from './BranchMove';

const mark = (x: number, y: number, r = 15, reach = 75) => ({ x, y, r, reach });

describe('Branch', () => {
  it('plays its beats in order, the card last, within two seconds', () => {
    expect([...BRANCH_AT]).toEqual([...BRANCH_AT].sort((a, b) => a - b));
    expect(BRANCH_AT[BRANCH_AT.length - 1]).toBeLessThanOrEqual(2000);
  });

  it('opens the card clear of the concept’s name, never closer than the app’s gap', () => {
    expect(cardGap(mark(0, 0, 15, 75))).toBe(72);
    expect(cardGap(mark(0, 0, 15, 10))).toBe(14);
  });

  it('moves the camera only as far as the card needs', () => {
    // Room already: no move.
    expect(branchCamera({ w: 800, h: 600 }, mark(200, 100))).toEqual({ x: 0, y: 0 });
    // Too low: up just enough for the card's foot to clear the lane's.
    const low = mark(300, 420);
    const up = branchCamera({ w: 800, h: 500 }, low);
    expect(up.x).toBe(0);
    expect(low.y + up.y - low.r - CARD_ROOM.above + CARD_ROOM.h).toBeLessThanOrEqual(500);
    expect(low.y + up.y - low.r - CARD_ROOM.above + CARD_ROOM.h).toBeGreaterThan(470);
    // Too far right: left, likewise.
    expect(branchCamera({ w: 700, h: 600 }, mark(500, 100)).x).toBeLessThan(0);
  });

  it('grows the branch from one dot’s edge to the other’s, and not at all when they touch', () => {
    const line = branchLine(mark(0, 0, 10), mark(0, 100, 10))!;
    expect(line).toEqual({ x1: 0, y1: 14, x2: 0, y2: 86 });
    expect(branchLine(mark(0, 0, 10), mark(0, 20, 10))).toBeNull();
  });
});
