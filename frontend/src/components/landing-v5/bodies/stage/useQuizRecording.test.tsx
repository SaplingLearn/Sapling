// @vitest-environment jsdom
/**
 * The recorded quiz at Check (./useQuizRecording): it answers itself on
 * the question screen, right, right, wrong (Grow's recording), its results
 * the recording's 47%, never written to the thread store; it waits while
 * off screen, never takes focus, and a press or "Your turn" hands the
 * visitor their own quiz.
 */
import React from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { RECORDED_OUTCOMES, RECORDED_RUN } from '@/lib/landing/bodies/stage/story';
import { THREAD_QUESTIONS, startQuiz } from '@/lib/landing/quizModel';
import { THREAD_START_MASTERY, getThreadMastery, resetThreadMastery } from '@/lib/landing/thread';

const motion = vi.hoisted(() => ({ reduced: false }));
vi.mock('@/lib/usePrefersReducedMotion', () => ({ usePrefersReducedMotion: () => motion.reduced }));

import { StageQuiz } from './StageQuiz';
import { BEAT, nextBeat, recordedChoice } from './useQuizRecording';
import { useStageCheck } from './useStageQuiz';

beforeAll(() => {
  // jsdom has no Web Animations; the presses are only a picture.
  Element.prototype.animate ??= (() => ({})) as unknown as Element['animate'];
});

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  resetThreadMastery();
  motion.reduced = false;
  vi.useRealTimers();
});

function Check({ playing = true }: { playing?: boolean }) {
  const check = useStageCheck(THREAD_START_MASTERY);
  return <StageQuiz state={check.quiz} recording={check.recording} playing={playing} onTake={check.take} opening={THREAD_START_MASTERY} onSeeMap={() => {}} />;
}

const quizScreen = () => screen.getByTestId('landing-quiz-screen');
const verdict = () => screen.getByTestId('quiz-review-verdict');
const advance = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

describe('the recording’s beats', () => {
  it('chooses the key where the recorded answer was right, another option where it was missed', () => {
    const quiz = startQuiz(THREAD_START_MASTERY);
    quiz.items.forEach((item, at) => {
      const q = THREAD_QUESTIONS.find((x) => x.id === item.question.id)!;
      expect(recordedChoice(item.question.id, at) === q.correct).toBe(RECORDED_OUTCOMES[at]);
    });
    expect(nextBeat(quiz)).toEqual({ after: BEAT.choose, act: 'choose', index: recordedChoice(quiz.items[0].question.id, 0) });
  });
});

describe('the recorded quiz at Check', () => {
  it('answers itself right, right, wrong, then shows the recording’s result without writing the store, and starts over', () => {
    const outside = document.createElement('button');
    document.body.append(outside);
    outside.focus();
    render(<Check />);
    expect(quizScreen().dataset.recording).toBe('true');
    expect(screen.getByTestId('landing-quiz-take').textContent).toBe('Your turn');
    // A picture of the quiz: its question and controls are inert.
    expect(screen.getByTestId('quiz-answer-option-A').closest('[inert]')).toBeTruthy();
    expect(screen.getByTestId('landing-quiz-primary').closest('[inert]')).toBeTruthy();

    const outcomes: (string | null)[] = [];
    RECORDED_OUTCOMES.forEach((right, at) => {
      expect(verdict().hasAttribute('data-outcome')).toBe(false);
      advance(BEAT.choose);
      advance(BEAT.submit);
      outcomes.push(verdict().getAttribute('data-outcome'));
      expect(getThreadMastery()).toBe(THREAD_START_MASTERY);
      advance(right ? BEAT.right : BEAT.wrong);
      if (at < RECORDED_OUTCOMES.length - 1) expect(verdict().hasAttribute('data-outcome')).toBe(false);
    });
    expect(outcomes).toEqual(['correct', 'correct', 'incorrect']);
    expect(quizScreen().dataset.phase).toBe('results');
    expect(screen.getByTestId('landing-quiz-outcome').textContent).toContain(`${Math.round(RECORDED_RUN.after * 100)}%`);
    // The recording's result is Grow's recording: the store stays the visitor's.
    expect(getThreadMastery()).toBe(THREAD_START_MASTERY);
    // It never took focus.
    expect(document.activeElement).toBe(outside);

    advance(BEAT.results);
    expect(quizScreen().dataset.phase).toBe('active');
    expect(verdict().hasAttribute('data-outcome')).toBe(false);
    outside.remove();
  });

  it('waits where it is while off screen', () => {
    const { rerender } = render(<Check playing={false} />);
    advance(BEAT.choose + BEAT.submit + BEAT.right);
    expect(screen.getByTestId('quiz-answer-option-A').getAttribute('aria-checked')).not.toBe('true');
    expect(verdict().hasAttribute('data-outcome')).toBe(false);
    rerender(<Check playing />);
    advance(BEAT.choose);
    advance(BEAT.submit);
    expect(verdict().getAttribute('data-outcome')).toBe('correct');
  });

  it('hands the visitor their own quiz on a press, first answer focused from Your turn', () => {
    render(<Check />);
    advance(BEAT.choose);
    advance(BEAT.submit);
    expect(verdict().getAttribute('data-outcome')).toBe('correct');
    fireEvent.pointerDown(screen.getByTestId('landing-quiz-take'));
    fireEvent.click(screen.getByTestId('landing-quiz-take'));
    expect(quizScreen().dataset.recording).toBeUndefined();
    expect(screen.queryByTestId('landing-quiz-take')).toBeNull();
    expect(verdict().hasAttribute('data-outcome')).toBe(false);
    expect(document.activeElement?.getAttribute('role')).toBe('radio');
    // Nothing plays on the visitor's quiz.
    advance(BEAT.choose);
    advance(BEAT.submit);
    expect(verdict().hasAttribute('data-outcome')).toBe(false);
  });

  it('takes the quiz on a press on the question itself', () => {
    render(<Check />);
    fireEvent.pointerDown(quizScreen().querySelector('.quiz-question__body')!);
    expect(quizScreen().dataset.recording).toBeUndefined();
  });

  it('under reduced motion is the visitor’s quiz, still', () => {
    motion.reduced = true;
    render(<Check />);
    expect(quizScreen().dataset.recording).toBeUndefined();
    expect(screen.queryByTestId('landing-quiz-take')).toBeNull();
  });
});
