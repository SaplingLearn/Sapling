/**
 * The sample term's mastery is the app's own arithmetic: every quiz moves a
 * concept by exactly what the backend's `mastery_after` would
 * (./masteryAfter), every tutor turn stays inside the turn's band, and the
 * guides read their tiers off those values.
 */
import { describe, expect, it } from 'vitest';
import { tierFor } from '@/lib/graph/nodeStyle';
import { attemptsBy, masteryOn, STEPS } from './history';
import { masteryAfter, PER_CORRECT, PER_WRONG, QUIZ_LENGTHS, TUTOR_MAX, TUTOR_MIN } from './masteryAfter';
import { EARLIER_GUIDES } from './shelf';
import { STOP_DAY } from './term';

describe('masteryAfter (backend/services/quiz/config.py mastery_after)', () => {
  it('adds 0.03 a right answer, takes 0.02 a wrong one, and clamps to [0, 1]', () => {
    expect(PER_CORRECT).toBe(0.03);
    expect(PER_WRONG).toBe(0.02);
    expect(masteryAfter(0.5, 7, 10)).toBeCloseTo(0.5 + 0.21 - 0.06, 10);
    expect(masteryAfter(0.99, 10, 10)).toBe(1);
    expect(masteryAfter(0.01, 0, 10)).toBe(0);
  });
});

describe('the sample term’s history', () => {
  const quizzes = STEPS.filter((s) => s.kind === 'quiz');
  const turns = STEPS.filter((s) => s.kind === 'tutor');

  it('moves every quiz’s concept by exactly what the app would, from where it stood', () => {
    expect(quizzes.length).toBeGreaterThan(50);
    for (const s of quizzes) {
      if (s.kind !== 'quiz') continue;
      expect(QUIZ_LENGTHS).toContain(s.of);
      expect(s.right).toBeGreaterThanOrEqual(0);
      expect(s.right).toBeLessThanOrEqual(s.of);
      expect(s.to).toBe(masteryAfter(s.before, s.right, s.of));
    }
  });

  it('chains each concept’s steps: one starts where the last left it, the first at 0', () => {
    const last = new Map<string, number>();
    for (const s of STEPS) {
      const k = `${s.course}:${s.concept}`;
      expect(s.before).toBe(last.get(k) ?? 0);
      last.set(k, s.to);
    }
  });

  it('keeps each tutor turn inside the turn’s band (agents/tools/graph.py)', () => {
    for (const s of turns) {
      const moved = s.to - s.before;
      expect(moved).toBeGreaterThanOrEqual(TUTOR_MIN);
      expect(moved).toBeLessThanOrEqual(TUTOR_MAX + 1e-12);
    }
  });

  it('gives each attempt the mastery before and after its quiz', () => {
    const attempts = attemptsBy(STOP_DAY.quizzes);
    expect(attempts.length).toBeGreaterThan(0);
    for (const a of attempts) {
      expect(a.mastery_after).toBe(masteryAfter(a.mastery_before ?? 0, a.score ?? 0, a.total ?? 0));
    }
  });
});

describe('the Exam 1 guide', () => {
  it('reads each section’s tier off the mastery its concept had the day it was made', () => {
    const guide = EARLIER_GUIDES.find((g) => g.id === 'sample-guide-ma242-exam-1')!;
    const then = masteryOn(new Date(guide.generated_at!));
    for (const bar of guide.bars) {
      expect(bar.tier).toBe(tierFor(then.get(`sample-ma242:${bar.title}`) ?? 0));
    }
    expect(guide.bars.map((b) => b.tier)).toEqual(['struggling', 'learning', 'learning']);
  });
});
