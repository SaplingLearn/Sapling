import { describe, expect, it } from 'vitest';
import { GRADES_AFTER, GRADES_BEFORE, GRADES_FINAL_ID, GRADES_FINAL_TRY } from '@/lib/landing/features/grades';
import { graded, letterFor, predict } from './model';

describe('the Grades recording’s story', () => {
  it('is a B+ before the sync and an A− after it', () => {
    const before = graded(GRADES_BEFORE);
    const after = graded(GRADES_AFTER);
    expect(before.letter).toBe('B+');
    expect(after.letter).toBe('A-');
    expect(after.percent!).toBeGreaterThan(before.percent!);
  });

  it('predicts an A from the score the predictor tries on the final', () => {
    const after = graded(GRADES_AFTER);
    const tried = new Map([[GRADES_FINAL_ID, { earned: GRADES_FINAL_TRY, possible: 100, curveClassMean: null, curveClassSd: null }]]);
    expect(predict(after, new Map())).toBeNull();
    expect(predict(after, tried)?.letter).toBe('A');
    // A 90 on the final keeps the A−: the try is what an A takes.
    const lower = new Map([[GRADES_FINAL_ID, { earned: 90, possible: 100, curveClassMean: null, curveClassSd: null }]]);
    expect(predict(after, lower)?.letter).toBe('A-');
  });

  it('reads a letter off the scale as the screen rounds it', () => {
    expect(letterFor(GRADES_BEFORE.letter_scale, 89.99995)).toBe('A-');
    expect(letterFor(GRADES_BEFORE.letter_scale, 89.9)).toBe('B+');
    expect(letterFor(null, 95)).toBeNull();
  });
});
