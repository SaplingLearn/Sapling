import { describe, expect, it } from 'vitest';
import { FEATURE_QUIZ } from '@/lib/landing/features/quiz';
import { FADE } from '../recording/reel';
import { QUIZ_CLICKS, QUIZ_REEL, QUIZ_SHOTS } from './reel';

describe('the Quizzes card reel', () => {
  it('runs about sixteen seconds, fades included', () => {
    expect(QUIZ_REEL.length).toBeGreaterThan(14);
    expect(QUIZ_REEL.length).toBeLessThan(17);
    expect(QUIZ_REEL.length).toBeCloseTo(QUIZ_SHOTS.reduce((s, x) => s + x.move + x.hold, 0) + 2 * FADE);
  });

  it('does every act inside its shot’s hold, in order', () => {
    for (const shot of QUIZ_SHOTS) {
      const times = (shot.acts ?? []).map((a) => a.at);
      expect(times).toEqual([...times].sort((a, b) => a - b));
      times.forEach((t) => {
        expect(t).toBeGreaterThan(0);
        expect(t).toBeLessThan(shot.hold);
      });
    }
  });

  it('clicks only the screen’s own buttons, and calls only its own steps', () => {
    const acts = QUIZ_SHOTS.flatMap((s) => s.acts ?? []);
    expect(acts.every((a) => (a.click ? (QUIZ_CLICKS as readonly string[]).includes(a.click) : a.call === 'key' || a.call === 'score'))).toBe(true);
  });

  it('types the typed answer one key at a time, and submits each question once', () => {
    const acts = QUIZ_SHOTS.flatMap((s) => s.acts ?? []);
    const typed = FEATURE_QUIZ.find((q) => q.typed)?.typed ?? '';
    expect(acts.filter((a) => a.call === 'key')).toHaveLength(typed.length);
    expect(acts.filter((a) => a.click === 'quiz-submit-answer')).toHaveLength(FEATURE_QUIZ.length);
    expect(acts.filter((a) => a.click === 'quiz-next')).toHaveLength(FEATURE_QUIZ.length);
    expect(acts.filter((a) => a.call === 'score')).toHaveLength(1);
  });
});
