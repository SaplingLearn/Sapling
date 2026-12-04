/**
 * The Thread body's fixtures: the quiz moves mastery by the backend's own
 * amounts (read from backend/services/quiz/config.py, so a change there
 * fails here), Eigenvalues can cross into learning but never reach mastered
 * in one quiz, the keys are spread, and the tutor's searched turns are tutor
 * turns that name a document.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tierFor } from '@/lib/graph/nodeStyle';
import {
  THREAD_QUESTIONS, answerQuestion, keyFor, nextQuestion, pickQuestions, select, startQuiz, submitQuiz,
} from '@/lib/landing/quizModel';
import { THREAD_SESSIONS } from '@/lib/landing/threadSessions';
import { DELTA_PER_CORRECT, DELTA_PER_WRONG, THREAD_BANK, THREAD_OPENING, masteryAfter, withAppMastery } from './quiz';
import { SOCRATIC_LAST, THREAD_TUTOR_SESSIONS } from './sessions';

const CONFIG = fileURLToPath(new URL('../../../../../../backend/services/quiz/config.py', import.meta.url));

function backendDelta(name: string): number {
  const match = readFileSync(CONFIG, 'utf8').match(new RegExp(`^${name}\\s*=\\s*([0-9.]+)`, 'm'));
  if (!match) throw new Error(`${name} is not in ${CONFIG}`);
  return Number(match[1]);
}

describe('the Thread quiz’s mastery', () => {
  it('moves by the backend’s own amounts, once per submitted quiz', () => {
    expect(DELTA_PER_CORRECT).toBe(backendDelta('MASTERY_DELTA_PER_CORRECT'));
    expect(DELTA_PER_WRONG).toBe(backendDelta('MASTERY_DELTA_PER_WRONG'));
  });

  it('takes Eigenvalues into learning on 2 or 3 right, and never to mastered', () => {
    expect(tierFor(THREAD_OPENING)).toBe('struggling');
    const after = [0, 1, 2, 3].map((score) => masteryAfter(THREAD_OPENING, score, 3));
    expect(after).toEqual([0.36, 0.41, 0.46, 0.51]);
    expect(after.map(tierFor)).toEqual(['struggling', 'struggling', 'learning', 'learning']);
  });

  it('rewrites a submitted quiz’s result with them', () => {
    let quiz = startQuiz(THREAD_OPENING, { bank: THREAD_BANK });
    for (let i = 0; i < quiz.items.length; i++) {
      quiz = answerQuestion(select(quiz, keyFor(quiz)!.correct));
      quiz = nextQuestion(quiz);
    }
    const done = withAppMastery(submitQuiz(quiz));
    expect(done.phase).toBe('results');
    expect(done.result).toMatchObject({ score: 3, total: 3, mastery_before: THREAD_OPENING, mastery_after: 0.51 });
  });
});

describe('the Thread quiz’s keys', () => {
  it('are the fixture’s questions and answers, with the right option moved', () => {
    THREAD_BANK.forEach((q, i) => {
      const was = THREAD_QUESTIONS[i];
      expect(q.question).toBe(was.question);
      expect(q.options[q.correct]).toBe(was.options[was.correct]);
      expect([...q.options].sort()).toEqual([...was.options].sort());
    });
  });

  it('never repeat a letter in a quiz, at any tier, and no letter keys more than three', () => {
    for (const mastery of [THREAD_OPENING, 0.5, 0.8]) {
      const keys = pickQuestions(mastery, THREAD_BANK).map((q) => q.correct);
      expect(new Set(keys).size).toBe(keys.length);
    }
    for (const letter of [0, 1, 2, 3]) expect(THREAD_BANK.filter((q) => q.correct === letter).length).toBeLessThanOrEqual(3);
  });
});

describe('the Thread tutor sessions', () => {
  it('mark only tutor turns as searched, and the searched replies name a document', () => {
    for (const s of THREAD_TUTOR_SESSIONS) {
      for (const i of s.searched) {
        expect(s.turns[i].role).toBe('assistant');
        expect(s.turns[i].text).toMatch(/Lecture 9 notes/);
      }
    }
    expect(THREAD_TUTOR_SESSIONS.find((s) => s.id === 'socratic')!.searched).toEqual([4]);
  });

  it('are the landing’s recordings otherwise, turn for turn', () => {
    THREAD_TUTOR_SESSIONS.forEach((s, k) => {
      const was = THREAD_SESSIONS[k];
      expect(s.turns.length).toBe(was.turns.length);
      s.turns.forEach((t, i) => {
        if (t.text === SOCRATIC_LAST) return;
        expect(t).toEqual(was.turns[i]);
      });
    });
  });
});
