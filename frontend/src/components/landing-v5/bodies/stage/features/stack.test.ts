import { describe, expect, it } from 'vitest';
import { FLIGHT_MS, SHOWN, STAGGER_MS, flightOf, restPose, routesFor, slotOf, transformOf } from './stack';

describe('the feature stack', () => {
  it('counts a card’s slot from the front card, round the deck', () => {
    expect(slotOf(3, 3, 8)).toBe(0);
    expect(slotOf(4, 3, 8)).toBe(1);
    expect(slotOf(2, 3, 8)).toBe(7);
  });

  it('lays the front card flat and fans five; the rest wait unseen under the fifth', () => {
    expect(transformOf(restPose(0, 8))).toBe('translate(-50%, 0px) translate(0px, 0px) rotate(0deg)');
    const poses = Array.from({ length: 8 }, (_, slot) => restPose(slot, 8));
    expect(poses.map((p) => p.opacity)).toEqual([1, 1, 1, 1, 1, 0, 0, 0]);
    expect(poses.slice(0, SHOWN).map((p) => p.turn)).toEqual([0, 3, 6, 9, 11]);
    expect(transformOf(poses[7])).toBe(transformOf(poses[SHOWN - 1]));
    // The nearer the front, the higher it is drawn.
    expect(poses.map((p) => p.z)).toEqual([8, 7, 6, 5, 4, 3, 2, 1]);
  });

  it('sends the cards in front of the new one off, the front one first', () => {
    expect(routesFor(8, 0, 2)).toEqual([
      { kind: 'leave', order: 0 },
      { kind: 'leave', order: 1 },
      ...Array.from({ length: 6 }, () => ({ kind: 'shift' })),
    ]);
    expect(routesFor(8, 7, 0)[7]).toEqual({ kind: 'leave', order: 0 });
    expect(routesFor(8, 4, 4).every((r) => r.kind === 'shift')).toBe(true);
  });

  it('goes back the short way: the cards come in, the new front one last', () => {
    const routes = routesFor(8, 2, 0);
    expect(routes[0]).toEqual({ kind: 'enter', order: 1 });
    expect(routes[1]).toEqual({ kind: 'enter', order: 0 });
    expect(routes.slice(2).every((r) => r.kind === 'shift')).toBe(true);
  });

  it('flies a leaving card off the left, then fades it in at the back', () => {
    const from = { transform: transformOf(restPose(0, 8)), opacity: 1, z: 8 };
    const to = restPose(7, 8);
    const flight = flightOf({ kind: 'leave', order: 1 }, from, to, 1200)!;
    expect(flight.duration).toBe(FLIGHT_MS);
    expect(flight.delay).toBe(STAGGER_MS);
    expect(flight.frames[1].transform).toContain('translate(-1200px');
    expect(flight.frames[0].zIndex).toBeGreaterThan(8);
    const last = flight.frames[flight.frames.length - 1];
    expect(last).toMatchObject({ transform: transformOf(to), opacity: 0, zIndex: 1 });
  });

  it('leaves a card alone that is unseen before and after', () => {
    const hidden = restPose(6, 8);
    expect(flightOf({ kind: 'shift' }, { transform: transformOf(hidden), opacity: 0, z: 2 }, restPose(5, 8), 1200)).toBeNull();
  });
});
