import { describe, expect, it } from 'vitest';
import { RECORDED_RUN } from '@/lib/landing/bodies/stage/story';
import { TREE_NEXT_ID, treeDemo } from '@/lib/landing/features/tree';
import { THREAD_CONCEPT_ID } from '@/lib/landing/thread';
import { FADE } from '../recording/reel';
import { BEATS, TREE_REEL, TREE_SHOTS, parseStep, stepName } from './script';

/** Every act of the reel, at its time (seconds from the reel's start). */
function timeline() {
  let start = FADE;
  return TREE_SHOTS.flatMap((shot) => {
    const acts = (shot.acts ?? []).map((a) => ({ at: start + a.at, call: a.call ?? '' }));
    start += shot.move + shot.hold;
    return acts;
  });
}

describe('the Knowledge tree reel', () => {
  it('lasts about thirteen seconds, both fades included', () => {
    expect(TREE_REEL.length).toBeGreaterThan(12);
    expect(TREE_REEL.length).toBeLessThan(15);
  });

  it('scrolls nothing: every shot holds its beat, glide and rest', () => {
    TREE_SHOTS.forEach((shot, i) => {
      expect(shot.to).toBeNull();
      expect(shot.move).toBe(0);
      expect(shot.hold).toBeCloseTo(BEATS[i].move + BEATS[i].hold);
    });
  });

  it('hovers Eigenvalues, opens it, presses Quiz, lands the quiz, closes the card, then rests on Diagonalization', () => {
    const calls = timeline().map((a) => a.call);
    const eig = BEATS.findIndex((b) => b.to.kind === 'node' && b.to.id === THREAD_CONCEPT_ID);
    const quiz = BEATS.findIndex((b) => b.to.kind === 'action');
    const close = BEATS.findIndex((b) => b.to.kind === 'close');
    const next = BEATS.findIndex((b) => b.to.kind === 'node' && b.to.id === TREE_NEXT_ID);
    const order = [`land:${eig}`, `click:${eig}`, `leave:${eig}`, `click:${quiz}`, 'result', `click:${close}`, `land:${next}`, `leave:${next}`];
    const where = order.map((c) => calls.indexOf(c));
    expect(where.every((w) => w >= 0)).toBe(true);
    expect([...where].sort((a, b) => a - b)).toEqual(where);
  });

  it('clicks only once the pointer has landed, and every act is inside its shot', () => {
    TREE_SHOTS.forEach((shot, i) => {
      (shot.acts ?? []).forEach((a) => {
        expect(a.at).toBeGreaterThanOrEqual(0);
        expect(a.at).toBeLessThanOrEqual(shot.hold);
        if (a.call?.startsWith('click:')) expect(a.at).toBeGreaterThanOrEqual(BEATS[i].move);
      });
    });
  });

  it('comes back to rest with the tree in the middle, so the loop has no seam', () => {
    expect(BEATS[0].to.kind).toBe('rest');
    expect(BEATS[BEATS.length - 1].to.kind).toBe('rest');
    expect(BEATS[BEATS.length - 1].pan).toBe('out');
  });

  it('names its steps both ways', () => {
    expect(parseStep(stepName({ kind: 'click', beat: 3 }))).toEqual({ kind: 'click', beat: 3 });
    expect(parseStep('result')).toEqual({ kind: 'result' });
    expect(parseStep('click:99')).toBeNull();
    expect(parseStep('wave:1')).toBeNull();
  });
});

describe('the tree it plays', () => {
  const demo = treeDemo(Date.UTC(2026, 9, 17, 15));
  const eig = (nodes: typeof demo.before.nodes) => nodes.find((n) => n.id === THREAD_CONCEPT_ID);

  it('is MA 242 alone: its hub, its seven concepts and the links among them', () => {
    expect(demo.before.nodes).toHaveLength(8);
    expect(demo.before.nodes.every((n) => n.course_id === 'sample-ma242')).toBe(true);
    const ids = new Set(demo.before.nodes.map((n) => n.id));
    expect(demo.edges.every((e) => ids.has(e.source) && ids.has(e.target))).toBe(true);
  });

  it('moves Eigenvalues by the recorded run, struggling to learning, with the quiz listed first', () => {
    expect(eig(demo.before.nodes)).toMatchObject({ mastery_score: RECORDED_RUN.before, mastery_tier: 'struggling' });
    expect(eig(demo.after.nodes)).toMatchObject({ mastery_score: RECORDED_RUN.after, mastery_tier: 'learning' });
    expect(demo.after.attempts[0]).toMatchObject({ mastery_before: RECORDED_RUN.before, mastery_after: RECORDED_RUN.after, score: 2, total: 3 });
    expect(demo.after.attempts.slice(1)).toEqual(demo.before.attempts);
  });
});
