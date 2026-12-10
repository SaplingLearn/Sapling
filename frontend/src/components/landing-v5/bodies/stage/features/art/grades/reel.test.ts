import { describe, expect, it } from 'vitest';
import { ACT, DRAG_SECONDS, GRADES_REEL, SHOTS } from './reel';

const acts = SHOTS.flatMap((shot, i) => (shot.acts ?? []).map((a) => ({ ...a, shot: i })));
const order = acts.map((a) => a.call);

describe('the Grades recording’s reel', () => {
  it('lasts about fifteen seconds', () => {
    expect(GRADES_REEL.length).toBeGreaterThan(12);
    expect(GRADES_REEL.length).toBeLessThan(15.5);
  });

  it('opens at the page’s top, where the sync is', () => {
    expect(SHOTS[0].to).toBeNull();
  });

  it('does every act inside its shot’s hold, in time order', () => {
    for (const shot of SHOTS) {
      const at = (shot.acts ?? []).map((a) => a.at);
      for (const t of at) expect(t).toBeLessThan(shot.hold);
      expect(at).toEqual([...at].sort((a, b) => a - b));
    }
  });

  it('is only the recording’s own steps, each once', () => {
    expect(acts.every((a) => a.call && !a.click)).toBe(true);
    expect(new Set(order).size).toBe(order.length);
    expect(new Set(order)).toEqual(new Set(Object.values(ACT)));
  });

  it('tells the story in order: aim, press, land; then the row; then the drag', () => {
    const at = (name: string) => order.indexOf(name);
    expect(at(ACT.aimSync)).toBeLessThan(at(ACT.sync));
    expect(at(ACT.sync)).toBeLessThan(at(ACT.land));
    expect(at(ACT.land)).toBeLessThan(at(ACT.aimMidterms));
    expect(at(ACT.aimMidterms)).toBeLessThan(at(ACT.openMidterms));
    expect(at(ACT.openMidterms)).toBeLessThan(at(ACT.arrive));
    expect(at(ACT.aimFinal)).toBeLessThan(at(ACT.drag));
    expect(at(ACT.drag)).toBeLessThan(at(ACT.release));
  });

  it('leaves the pointer time to glide before each press, and the drag time to finish', () => {
    const one = (name: string) => acts.find((a) => a.call === name)!;
    expect(one(ACT.sync).at - one(ACT.aimSync).at).toBeGreaterThanOrEqual(0.64);
    expect(one(ACT.openMidterms).at - one(ACT.aimMidterms).at).toBeGreaterThanOrEqual(0.64);
    expect(one(ACT.drag).at - one(ACT.aimFinal).at).toBeGreaterThanOrEqual(0.64);
    expect(one(ACT.release).at - one(ACT.drag).at).toBeGreaterThan(DRAG_SECONDS);
  });

  it('brings the new row in on the shot that shows Graded work', () => {
    const arrive = acts.find((a) => a.call === ACT.arrive)!;
    expect(SHOTS[arrive.shot].to).toMatch(/^#category-/);
  });
});
