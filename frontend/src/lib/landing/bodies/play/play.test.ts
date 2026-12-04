/**
 * The 'play' workspace's fixtures say only what the graph and the quiz model
 * can back: every concept is a node of the sample semester, each recorded
 * session is in a different one of the three modes, every quiz run has
 * enough questions, and an answer moves the concept by the quiz model's own
 * rules (never harder after a wrong answer).
 */
import { afterEach, describe, expect, it } from 'vitest';
import { MASTERY_PALETTE, shadeFor, tierFor } from '@/lib/graph/nodeStyle';
import { DIFFICULTIES, MASTERY_SLIP, MASTERY_STEP, THREAD_QUESTIONS, quizDone } from '../roundOneQuiz';
import { SAMPLE_GRAPH } from '../../sampleCourse';
import { DEFAULT_CONCEPT, GRAPH_CONCEPT_COUNT, PLAY_CONCEPTS, UNRECORDED_COUNT, courseNodeIds, keepMarkWithMath, neighboursOf, playConcept } from './concepts';
import { getMasteries, markColor, resetMastery, setMastery, tierSignature, withMasteries, withNeutralHubs } from './mastery';
import { nextConceptQuestion, startConceptQuiz, submitAnswer, verdictLine } from './quiz';

afterEach(() => resetMastery());

describe('the play concepts', () => {
  it('are nodes of the sample semester, one per course, opening on Eigenvalues struggling', () => {
    const ids = new Set(SAMPLE_GRAPH.nodes.map((n) => n.id));
    for (const c of PLAY_CONCEPTS) expect(ids.has(c.id)).toBe(true);
    expect(new Set(PLAY_CONCEPTS.map((c) => c.courseId)).size).toBe(PLAY_CONCEPTS.length);
    expect(DEFAULT_CONCEPT.name).toBe('Eigenvalues');
    expect(tierFor(DEFAULT_CONCEPT.startMastery)).toBe('struggling');
    expect(GRAPH_CONCEPT_COUNT).toBe(22);
    expect(UNRECORDED_COUNT).toBe(19);
  });

  it('show each of the three tutor modes once, in the app’s spelling, opening on the first exchange', () => {
    expect(PLAY_CONCEPTS.map((c) => c.session.mode).sort()).toEqual(['Expository', 'Socratic', 'Teach-back']);
    for (const c of PLAY_CONCEPTS) {
      expect(c.session.opening).toBe(2);
      expect(c.session.turns.length).toBeGreaterThan(c.session.opening);
    }
  });

  it('carry question banks that a run from any level can draw on, each well formed', () => {
    for (const c of PLAY_CONCEPTS) {
      const count = (d: string) => c.questions.filter((q) => q.difficulty === d).length;
      expect(count('Easy')).toBeGreaterThanOrEqual(3);
      for (const d of DIFFICULTIES) expect(count(d)).toBeGreaterThanOrEqual(1);
      expect(new Set(c.questions.map((q) => q.id)).size).toBe(c.questions.length);
      for (const q of c.questions) {
        expect(q.correct).toBeGreaterThanOrEqual(0);
        expect(q.correct).toBeLessThan(q.options.length);
        expect(new Set(q.options).size).toBe(q.options.length);
      }
    }
  });

  it('spread their keys over the letters: no letter holds more than 40% of a bank', () => {
    for (const c of PLAY_CONCEPTS) {
      const perLetter = new Map<number, number>();
      for (const q of c.questions) perLetter.set(q.correct, (perLetter.get(q.correct) ?? 0) + 1);
      for (const [letter, n] of perLetter) expect(n / c.questions.length, `${c.name}, letter ${'ABCD'[letter]}`).toBeLessThanOrEqual(0.4);
    }
  });

  it('never reward tapping one letter every time with a whole run right', () => {
    for (const c of PLAY_CONCEPTS) {
      for (let letter = 0; letter < 4; letter++) {
        let model = startConceptQuiz(c);
        let right = 0;
        for (;;) {
          model = submitAnswer(model, letter);
          if (model.answer?.correct) right++;
          if (quizDone(model)) break;
          model = nextConceptQuestion(c, model);
        }
        expect(right, `${c.name}, always ${'ABCD'[letter]}`).toBeLessThan(model.outcomes.length);
      }
    }
  });

  it('keep the thread’s Eigenvalues questions word for word, only reordered', () => {
    const eigen = playConcept('sample-ma242:Eigenvalues')!.questions;
    expect(eigen.map((q) => q.id)).toEqual(THREAD_QUESTIONS.map((q) => q.id));
    eigen.forEach((q, i) => {
      const thread = THREAD_QUESTIONS[i];
      expect([...q.options].sort()).toEqual([...thread.options].sort());
      expect(q.options[q.correct]).toBe(thread.options[thread.correct]);
    });
  });

  it('keep a mark after inline math with the math, the words unchanged', () => {
    expect(keepMarkWithMath('the definition yourself: $Av = \\lambda v$.')).toBe('the definition yourself: $Av = \\lambda v.$');
    expect(keepMarkWithMath('do to the vector $(1, 0)$?')).toBe('do to the vector $(1, 0)?$');
    expect(keepMarkWithMath('so $n$ grows and $x$ moves')).toBe('so $n$ grows and $x$ moves');
    const last = PLAY_CONCEPTS[0].session.turns.at(-1)!.text;
    expect(last.endsWith('v.$')).toBe(true);
  });

  it('frame a course as all of its nodes, its hub included', () => {
    const ids = courseNodeIds('sample-ma242');
    expect(ids.has('subject_root__sample-ma242')).toBe(true);
    expect(ids.has(DEFAULT_CONCEPT.id)).toBe(true);
    expect([...ids].every((id) => SAMPLE_GRAPH.nodes.find((n) => n.id === id)!.course_id === 'sample-ma242')).toBe(true);
  });

  it('read what a concept builds on and leads to off the graph', () => {
    expect(neighboursOf('sample-ma242:Eigenvalues')).toEqual({ buildsOn: ['Determinants', 'Vector spaces'], leadsTo: ['Diagonalization'] });
  });
});

describe('the play quiz', () => {
  const sampling = playConcept('sample-stat101:Sampling')!;

  it('a right answer raises the concept a step, across a tier, and the next question is harder', () => {
    const model = startConceptQuiz(sampling);
    expect(model.question.difficulty).toBe('Easy');
    const answered = submitAnswer(model, model.question.correct);
    expect(answered.mastery).toBeCloseTo(sampling.startMastery + MASTERY_STEP);
    expect(verdictLine(answered.answer!, sampling.name)).toBe('Sampling: up to Learning, 51%. Next question: Medium.');
    expect(nextConceptQuestion(sampling, answered).question.difficulty).toBe('Medium');
  });

  it('a wrong answer slips it a little and never makes the next question harder', () => {
    for (const c of PLAY_CONCEPTS) {
      let model = startConceptQuiz(c);
      for (let i = 0; i < 2; i++) {
        const before = model.question.difficulty;
        model = submitAnswer(model, (model.question.correct + 1) % model.question.options.length);
        expect(model.mastery).toBeCloseTo(Math.max(0, c.startMastery - MASTERY_SLIP * (i + 1)));
        model = nextConceptQuestion(c, model);
        expect(DIFFICULTIES.indexOf(model.question.difficulty)).toBeLessThanOrEqual(DIFFICULTIES.indexOf(before));
      }
      expect(new Set(model.asked).size).toBe(3);
    }
  });
});

describe('the play mastery store', () => {
  it('colours a concept mark by its tier, in a form ConceptNode leaves unshaded', () => {
    expect(markColor('struggling')).toBe('rgb(239 144 143)');
    expect(MASTERY_PALETTE.struggling.toLowerCase()).toBe('#ef908f');
    expect(shadeFor(markColor('learning'), 'sample-ma242:Eigenvalues')).toBe(markColor('learning'));
  });

  it('moves one concept, re-tiers its node, and changes the signature exactly on a tier change', () => {
    const id = DEFAULT_CONCEPT.id;
    const start = tierSignature(getMasteries());
    setMastery(id, 0.36);
    expect(tierSignature(getMasteries())).toBe(start);
    setMastery(id, 0.46);
    expect(tierSignature(getMasteries())).not.toBe(start);
    const node = withMasteries(SAMPLE_GRAPH.nodes, getMasteries()).find((n) => n.id === id)!;
    expect([node.mastery_score, node.mastery_tier]).toEqual([0.46, 'learning']);
    setMastery('sample-ma242:Vectors', 0.1);
    expect(getMasteries().has('sample-ma242:Vectors')).toBe(false);
    resetMastery(id);
    expect(getMasteries().get(id)).toBe(DEFAULT_CONCEPT.startMastery);
  });

  it('draws every course hub in the one hub brown and leaves concepts alone', () => {
    const drawn = withNeutralHubs(SAMPLE_GRAPH.nodes);
    drawn.forEach((n, i) => expect(n.color).toBe(n.is_subject_root ? MASTERY_PALETTE.hub : SAMPLE_GRAPH.nodes[i].color));
    expect(new Set(SAMPLE_GRAPH.nodes.filter((n) => n.is_subject_root).map((n) => n.color)).size).toBeGreaterThan(1);
  });
});
