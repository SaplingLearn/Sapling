/**
 * The semester timeline's sample term agrees with the stage above it and
 * with its own frames' words: the dates, the weeks, the masteries, and the
 * numbers each frame's text alternative states.
 */
import { describe, expect, it } from 'vitest';
import { STAGE_GUIDE, STAGE_GUIDE_READ_ON } from '@/lib/landing/bodies/stage/guide';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_START_MASTERY } from '@/lib/landing/thread';
import { graphOn, masteryOn } from './history';
import { finalsDecks } from './shelf';
import { STOPS, stopSummary } from './stops';
import { EXAM_2_ISO, STOP_DAY, TERM_START, day, weekOf } from './term';
import { agendaView, hubView, semesterView } from './views';

describe('the sample term', () => {
  it('starts on a Monday, and its weeks count whole days across the clock change', () => {
    expect(TERM_START.getDay()).toBe(1);
    expect(weekOf(TERM_START)).toBe(1);
    expect(weekOf(day(2026, 12, 13))).toBe(14);
    expect(weekOf(day(2026, 12, 14))).toBe(15);
  });

  it('has the stage’s Exam 2, a Tuesday in week 7, three days after the stage’s Saturday', () => {
    expect(EXAM_2_ISO).toBe(STAGE_GUIDE.due_date);
    const exam = new Date(`${EXAM_2_ISO}T00:00`);
    expect(exam.getDay()).toBe(2);
    expect(weekOf(exam)).toBe(7);
    expect(STOP_DAY.guide).toBe(STAGE_GUIDE_READ_ON);
    expect(weekOf(STAGE_GUIDE_READ_ON)).toBe(6);
  });

  it('gives the stops in term order, each a week label', () => {
    const weeks = STOPS.map((s) => Number(s.week.replace('Week ', '')));
    expect(weeks).toEqual([1, 3, 5, 6, 15]);
    for (const s of STOPS) expect(s.name.split(' ').length).toBeLessThanOrEqual(5);
  });

  it('leaves MA 242 on the stage’s Monday where the sample semester has it', () => {
    const monday = masteryOn(new Date(2026, 9, 12, 9, 0));
    for (const n of SAMPLE_GRAPH.nodes.filter((x) => x.course_id === 'sample-ma242' && !x.is_subject_root)) {
      expect(monday.get(n.id) ?? 0).toBeCloseTo(n.mastery_score, 5);
    }
    expect(monday.get('sample-ma242:Eigenvalues')).toBe(THREAD_START_MASTERY);
  });
});

describe('each stop’s frame', () => {
  it('syllabus: eight weeks from the week before the first class, Exam 2’s week the busiest', () => {
    const v = semesterView();
    expect(v.loads).toHaveLength(8);
    expect(v.lanes.map((l) => l.label)).toEqual(['CS 112', 'STAT 101', 'MA 242']);
    expect(v.heavyStart?.getTime()).toBe(day(2026, 10, 19).getTime());
    const agenda = agendaView();
    expect(agenda.groups.flatMap((g) => g.items.map((i) => i.title))).toEqual(['PS 1', 'Exam 1', 'Exam 2', 'Final exam']);
  });

  it('map: nine concepts after three weeks, five of them quizzed', () => {
    const { nodes } = graphOn(STOP_DAY.map);
    const concepts = nodes.filter((n) => !n.is_subject_root);
    expect(concepts).toHaveLength(9);
    expect(concepts.filter((n) => n.mastery_score > 0)).toHaveLength(5);
    expect(nodes.filter((n) => n.is_subject_root)).toHaveLength(3);
  });

  it('quizzes: Exam 2 selected, readiness 42% and up 11 this week, the four latest quizzes', () => {
    const v = hubView();
    expect(v.exam?.title).toBe('Exam 2');
    expect(v.exams.map((e) => e.title)).toEqual(['Exam 1', 'Exam 2', 'Final exam']);
    expect(v.band.label).toBe('Ready for Exam 2');
    expect(v.band.note).toBeNull();
    expect(v.ready).toEqual({ pct: 42, trend: 11 });
    expect(v.recent.slice(0, 4).map((r) => r.title)).toEqual(['Eigenvalues Quiz', 'Determinants Quiz', 'Orthogonality Quiz', 'Matrices Quiz']);
    expect(stopSummary('quizzes', THREAD_START_MASTERY)).toContain('42 percent, up 11 points');
  });

  it('finals: 14 due, 52 in all, the final in 3 days', () => {
    const decks = finalsDecks();
    expect(decks.map((d) => d.kind)).toEqual(['due', 'all', 'set', 'set']);
    expect(decks[0].cards).toBe(14);
    expect(decks[1].cards).toBe(52);
    expect(decks[2].fact).toEqual({ text: 'Exam in 3 days', urgent: true });
    expect(decks[3].fact).toBeNull();
    const said = stopSummary('finals', THREAD_START_MASTERY);
    expect(said).toContain('14 cards due');
    expect(said).toContain('all 52 cards');
  });
});

describe('a phone’s map', () => {
  it('is MA 242 alone: three concepts, two quizzed, and its hub', () => {
    const { nodes, edges } = graphOn(STOP_DAY.map, 'sample-ma242');
    expect(nodes.filter((n) => n.is_subject_root).map((n) => n.course_id)).toEqual(['sample-ma242']);
    const concepts = nodes.filter((n) => !n.is_subject_root);
    expect(concepts.map((n) => n.name)).toEqual(['Vectors', 'Matrices', 'Vector spaces']);
    expect(concepts.filter((n) => n.mastery_score > 0)).toHaveLength(2);
    expect(edges.every((e) => e.source.includes('ma242') && e.target.includes('ma242'))).toBe(true);
  });
});
