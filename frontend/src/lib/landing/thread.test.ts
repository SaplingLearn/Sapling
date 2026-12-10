/**
 * The landing's honesty rules for its fixtures: the act paints mastery in the
 * app's own colours, the graph, the tutor and the quiz are about one and the
 * same concept, the quiz runs as the app's does (questions picked up front,
 * each answer graded as given, mastery moved only at submit), and no tutor
 * replay runs longer than the page lets it.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { MASTERY_PALETTE, tierFor } from '@/lib/graph/nodeStyle';
import { pointColor, tierColors } from './engine/constellation/palette';
import {
  DIFFICULTIES, MASTERY_SLIP, MASTERY_STEP, QUIZ_LENGTH, THREAD_QUESTIONS, allAnswered, answerQuestion, difficultyMix, keyFor,
  masteryAfterQuiz, nextQuestion, select, startQuiz, submitQuiz, type LandingQuiz,
} from './quizModel';
import { replayLength } from './replay';
import { SAMPLE_GRAPH, SAMPLE_QUIZ } from './sampleCourse';
import {
  THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_START_MASTERY, getThreadMastery, resetThreadMastery, setThreadMastery,
  subscribeThreadMastery, withThreadMastery,
} from './thread';
import { THREAD_SESSIONS, THREAD_TOPIC } from './threadSessions';

describe('one concept around the loop', () => {
  it('is a node of the sample graph, and the tutor and the quiz name it by that id', () => {
    const node = SAMPLE_GRAPH.nodes.find((n) => n.id === THREAD_CONCEPT_ID);
    expect(node?.name).toBe(THREAD_CONCEPT);
    expect(THREAD_TOPIC.topic).toBe(THREAD_CONCEPT);
    for (const session of THREAD_SESSIONS) expect(session.conceptId).toBe(THREAD_CONCEPT_ID);
    expect(startQuiz().conceptId).toBe(THREAD_CONCEPT_ID);
    // The shipped page's quiz is on it too.
    expect(SAMPLE_QUIZ.conceptId).toBe(THREAD_CONCEPT_ID);
  });

  it('starts where the sample semester has it, struggling by the app’s own thresholds', () => {
    expect(THREAD_START_MASTERY).toBe(0.26);
    expect(tierFor(THREAD_START_MASTERY)).toBe('struggling');
  });
});

describe('the thread store', () => {
  afterEach(resetThreadMastery);

  it('carries one mastery to every reader, and the graph’s node takes it with the app’s tier', () => {
    let heard = 0;
    const off = subscribeThreadMastery(() => { heard += 1; });
    setThreadMastery(0.46);
    expect(getThreadMastery()).toBe(0.46);
    expect(heard).toBe(1);
    const node = withThreadMastery(SAMPLE_GRAPH.nodes, getThreadMastery()).find((n) => n.id === THREAD_CONCEPT_ID);
    expect(node).toMatchObject({ mastery_score: 0.46, mastery_tier: 'learning' });
    off();
    setThreadMastery(2);
    expect(getThreadMastery()).toBe(1);
    expect(heard).toBe(1);
  });
});

describe('the act’s palette', () => {
  it('is the app’s mastery palette, tier for tier, with each hub in its course colour, as the graph draws it', () => {
    const { hub: _brown, ...tiers } = MASTERY_PALETTE;
    expect(tierColors('app')).toEqual(tiers);
    expect(pointColor({ tier: 'learning', hub: true, courseColor: '#123456' }, 'app')).toBe('#123456');
    for (const [tier, color] of Object.entries(tiers)) {
      expect(pointColor({ tier: tier as keyof typeof tiers, courseColor: '#123456' }, 'app')).toBe(color);
    }
  });

  it('leaves the unnamed filler points unexplored, whatever tier they drew', () => {
    expect(pointColor({ tier: 'mastered', filler: true, courseColor: '' }, 'app')).toBe(MASTERY_PALETTE.unexplored);
  });
});

/** Every way through a quiz: each answer right or wrong, every answer given
 *  before the quiz is submitted. */
function* paths(quiz: LandingQuiz): Generator<LandingQuiz> {
  if (quiz.phase === 'submitting') {
    yield quiz;
    return;
  }
  for (const right of [true, false]) {
    const key = keyFor(quiz)!;
    const answered = answerQuestion(select(quiz, right ? key.correct : (key.correct + 1) % key.options.length));
    yield* paths(nextQuestion(answered));
  }
}

describe('the quiz model, as the app runs a quiz', () => {
  it('picks the whole quiz up front, its difficulty mix set by the concept’s mastery', () => {
    expect(difficultyMix(THREAD_START_MASTERY)).toEqual(['easy', 'easy', 'medium']);
    expect(difficultyMix(0.5)).toEqual(['easy', 'medium', 'hard']);
    expect(difficultyMix(0.97)).toEqual(['medium', 'hard', 'hard']);
    const start = startQuiz();
    expect(start.phase).toBe('active');
    expect(start.items.map((i) => i.question.difficulty)).toEqual(difficultyMix(THREAD_START_MASTERY));
    expect(new Set(start.items.map((i) => i.question.id)).size).toBe(QUIZ_LENGTH);
  });

  it('never changes a question after an answer: right or wrong, the rest of the quiz is the one it opened with', () => {
    const opened = startQuiz().items.map((i) => i.question.id);
    for (const done of paths(startQuiz())) expect(done.items.map((i) => i.question.id)).toEqual(opened);
  });

  it('grades each answer as it is given, with the question’s explanation, and leaves mastery alone until submit', () => {
    const start = startQuiz();
    const key = keyFor(start)!;
    const wrong = answerQuestion(select(start, (key.correct + 1) % 4));
    expect(wrong.phase).toBe('answered');
    expect(wrong.items[0].verdict).toEqual({ isCorrect: false, correctIndex: key.correct, correctAnswer: null, explanation: key.explanation });
    for (const done of paths(start)) {
      // Every question answered, the quiz not yet submitted: nothing moved.
      expect(allAnswered(done)).toBe(true);
      expect(done.result).toBeNull();
      expect(done.masteryBefore).toBe(THREAD_START_MASTERY);
      const submitted = submitQuiz(done);
      expect(submitted.phase).toBe('results');
      expect(submitted.result?.mastery_before).toBe(THREAD_START_MASTERY);
    }
  });

  it('moves mastery once, at submit, by its fixed amounts, with tiers from the app’s thresholds', () => {
    for (const done of paths(startQuiz())) {
      const result = submitQuiz(done).result!;
      const right = done.items.filter((i) => i.verdict?.isCorrect).length;
      expect(result.score).toBe(right);
      expect(result.mastery_after).toBeCloseTo(THREAD_START_MASTERY + right * MASTERY_STEP - (QUIZ_LENGTH - right) * MASTERY_SLIP, 5);
    }
    expect(masteryAfterQuiz(THREAD_START_MASTERY, [true, true, false])).toBe(0.51);
    expect(tierFor(masteryAfterQuiz(THREAD_START_MASTERY, [true, true, false]))).toBe('learning');
    // A quiz with a question still open cannot be submitted.
    expect(submitQuiz(startQuiz()).phase).toBe('active');
  });

  it('has three questions at each level, each with its right answer among its options, in plain-text stems', () => {
    for (const d of DIFFICULTIES) expect(THREAD_QUESTIONS.filter((q) => q.difficulty === d)).toHaveLength(3);
    for (const q of THREAD_QUESTIONS) {
      expect(q.options[q.correct]).toBeTruthy();
      // The question screen sets a stem as text: no LaTeX, no code-style lists.
      expect(q.question).not.toMatch(/[$\\[\]]/);
    }
  });
});

describe('the tutor replays', () => {
  it('are the Tutor screen’s three modes, open on a whole exchange and end on the tutor', () => {
    expect(THREAD_SESSIONS.map((s) => s.name)).toEqual(['Socratic', 'Expository', 'Teach-back']);
    for (const s of THREAD_SESSIONS) {
      expect(s.turns.at(-1)?.role).toBe('assistant');
      expect(new Set(s.turns.slice(0, s.opening).map((t) => t.role)).size).toBe(2);
    }
  });

  it('play for at most 12 seconds after the opening, so none outstays its stated length', () => {
    for (const s of THREAD_SESSIONS) expect(replayLength(s.turns, s.opening)).toBeLessThanOrEqual(12000);
  });
});
