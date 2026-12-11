// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ToastProvider } from '@/components/ToastProvider';
import { QUIZ_LABEL, QuizPage, QuizRecording } from './QuizRecording';
import { QUIZ_SHOTS } from './reel';
import { useFeatureQuiz, type FeatureQuiz } from './useFeatureQuiz';

afterEach(cleanup);

/** The card's page on its own quiz state, with the state's steps handed out. */
const handle: { current: FeatureQuiz | null } = { current: null };
function Harness() {
  const quiz = useFeatureQuiz();
  useEffect(() => {
    handle.current = quiz;
  });
  return <QuizPage session={quiz.session} actions={quiz.actions} />;
}
const quiz = () => handle.current!;

const byTestId = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);

describe('the Quizzes card recording', () => {
  it('is one inert picture, on the quiz screen’s first question', () => {
    render(<ToastProvider><QuizRecording playing={false} /></ToastProvider>);
    const picture = screen.getByRole('img', { name: QUIZ_LABEL });
    expect(picture.querySelector('[inert]')).not.toBeNull();
    expect(byTestId('quiz-panel')?.dataset.phase).toBe('active');
    expect(document.getElementById('quiz-question-stem')?.textContent).toMatch(/^If Av = λv/);
    expect(byTestId('quiz-question-meta')?.textContent).toContain('Eigenvalues · MA 242');
  });

  it('plays its script through the app’s own screens to the results', () => {
    render(<ToastProvider><Harness /></ToastProvider>);
    for (const shot of QUIZ_SHOTS) {
      for (const a of shot.acts ?? []) {
        if (a.click) {
          const button = byTestId(a.click);
          expect(button, a.click).not.toBeNull();
          fireEvent.click(button!);
        }
        if (a.call) act(() => quiz().act(a.call!));
      }
    }
    expect(byTestId('quiz-results')).not.toBeNull();
    expect(byTestId('quiz-results-score')?.textContent).toBe('2 of 3 correct');
    expect(byTestId('quiz-results-mastery')?.textContent).toBe('26% → 47% · struggling → learning');
    expect(byTestId('quiz-practise-missed')).not.toBeNull();
    // Each answer was the recorded one: right, right (typed), then missed.
    expect(quiz().session.items.map((i) => i.verdict?.isCorrect)).toEqual([true, true, false]);
    expect(quiz().session.items[1].answerText).toBe('12');
    expect(quiz().session.items[0].confidence).toBe('sure');
    expect(quiz().session.items.map((i) => i.question.difficulty)).toEqual(['easy', 'easy', 'medium']);
  });

  it('starts over on its first question, unanswered', () => {
    render(<ToastProvider><Harness /></ToastProvider>);
    fireEvent.click(byTestId('quiz-answer-option-B')!);
    act(() => quiz().restart());
    expect(quiz().session.cursor).toBe(0);
    expect(quiz().session.items[0].selectedIndex).toBeNull();
  });
});
