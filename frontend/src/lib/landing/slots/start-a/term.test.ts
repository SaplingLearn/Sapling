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
import { EXAM_2_ISO, STOP_DAY, SYLLABUS_DATES, TERM_START, day, weekOf } from './term';
import { MAP_WEEKS, agendaView, hubView, mapWeek, semesterView } from './views';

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

  it('leaves every concept on the stage’s Monday where the sample semester has it, on the map', () => {
    const monday = new Date(2026, 9, 12, 9, 0);
    const mastery = masteryOn(monday);
    const onMap = new Set(graphOn(new Date(2026, 9, 11)).nodes.map((n) => n.id));
    for (const n of SAMPLE_GRAPH.nodes.filter((x) => !x.is_subject_root)) {
      expect(mastery.get(n.id) ?? 0).toBeCloseTo(n.mastery_score, 5);
      expect(onMap.has(n.id)).toBe(true);
    }
    expect(mastery.get('sample-ma242:Eigenvalues')).toBe(THREAD_START_MASTERY);
  });
});

describe('each stop’s frame', () => {
  it('syllabus: eight weeks from the week before the first class, Exam 2’s week the busiest', () => {
    const v = semesterView();
    expect(v.loads).toHaveLength(8);
    expect(v.lanes.map((l) => l.label)).toEqual(['MA 242', 'STAT 101', 'CS 112']);
    expect(v.heavyStart?.getTime()).toBe(day(2026, 10, 19).getTime());
    // No week but Exam 2's holds three with an exam in it.
    expect(v.loads.map((w) => w.count)).toEqual([0, 2, 2, 3, 2, 3, 2, 3]);
    const agenda = agendaView();
    // September alone, so the agenda's dates only rise.
    const items = agenda.groups.flatMap((g) => g.items);
    expect(items.map((i) => i.title)).toEqual(['PS 1', 'PS 2', 'PS 3', 'Exam 1', 'PS 4']);
    expect(items.every((i) => i.iso.startsWith('2026-09'))).toBe(true);
    expect(items.map((i) => i.iso)).toEqual([...items.map((i) => i.iso)].sort());
  });

  it('syllabus: the dates around Exam 2 are the page’s shared ones, each read off a syllabus', () => {
    const at = (iso: string) => SYLLABUS_DATES.filter((d) => d.due_date === iso).map((d) => `${d.title} ${d.course_id}`);
    expect(at('2026-10-14')).toEqual(['PS 6 sample-ma242']);
    expect(at('2026-10-16')).toEqual(['Lab 4 sample-cs112']);
    expect(at('2026-10-20')).toEqual(['Exam 2 sample-ma242']);
    expect(at('2026-10-21')).toEqual(['PS 7 sample-cs112']);
    expect(at('2026-10-23')).toEqual(['Quiz 4 sample-stat101']);
    expect(at('2026-10-28')).toEqual(['PS 8 sample-ma242']);
    expect(SYLLABUS_DATES.every((d) => d.source === 'syllabus' && d.assignment_type === 'other')).toBe(true);
  });

  it('map: five, nine, then twelve concepts over the first three weeks, each week’s kept', () => {
    const weeks = MAP_WEEKS.map((d) => graphOn(d).nodes.filter((n) => !n.is_subject_root));
    expect(weeks.map((w) => w.length)).toEqual([5, 9, 12]);
    for (let i = 1; i < weeks.length; i++) {
      const now = new Set(weeks[i].map((n) => n.id));
      expect(weeks[i - 1].every((n) => now.has(n.id))).toBe(true);
    }
    expect(MAP_WEEKS.map((d) => weekOf(d))).toEqual([1, 2, 3]);
    // Every week is drawn on week 3's layout: the same nodes and edges, the
    // concepts not yet added hidden, never one added and then taken away.
    const drawn = MAP_WEEKS.map((_, i) => mapWeek(i));
    const ids = (i: number) => drawn[i].nodes.map((n) => n.id).sort();
    expect(ids(0)).toEqual(ids(2));
    expect(drawn.map((w) => w.hidden.size)).toEqual([7, 3, 0]);
    expect(drawn.map((w) => w.concepts)).toEqual([5, 9, 12]);
    expect(drawn.every((w) => w.edges.length === drawn[2].edges.length)).toBe(true);
    for (let i = 0; i < 2; i++) {
      for (const n of drawn[i].nodes.filter((x) => !drawn[i].hidden.has(x.id))) expect(drawn[i + 1].hidden.has(n.id)).toBe(false);
      // A shown concept carries its mastery that week, never a later one.
      for (const n of graphOn(MAP_WEEKS[i]).nodes) expect(drawn[i].nodes.find((x) => x.id === n.id)?.mastery_score).toBe(n.mastery_score);
    }
    expect(MAP_WEEKS[2]).toBe(STOP_DAY.map);
    const tiers = (c?: string) => {
      const out: Record<string, number> = {};
      for (const n of graphOn(STOP_DAY.map, c).nodes) if (!n.is_subject_root) out[n.mastery_tier ?? ''] = (out[n.mastery_tier ?? ''] ?? 0) + 1;
      return out;
    };
    expect(tiers()).toEqual({ learning: 5, struggling: 5, unexplored: 2 });
    expect(tiers('sample-ma242')).toEqual({ learning: 2, struggling: 1, unexplored: 1 });
    expect(stopSummary('map', THREAD_START_MASTERY)).toContain('twelve across three courses after week 3, five learning, five struggling and two not yet quizzed');
    expect(stopSummary('map', THREAD_START_MASTERY, true)).toContain('four concepts, two learning, one struggling and one not yet quizzed');
  });

  it('quizzes: Exam 2 selected, readiness 42% and up 14 this week, Eigenvalues up next, the latest quizzes', () => {
    const v = hubView();
    expect(v.exam?.title).toBe('Exam 2');
    expect(v.exams.map((e) => e.title)).toEqual(['Exam 1', 'Exam 2', 'Final exam']);
    expect(v.band.label).toBe('Ready for Exam 2');
    expect(v.band.note).toBeNull();
    expect(v.ready).toEqual({ pct: 42, trend: 14 });
    expect(v.focus?.name).toBe('Eigenvalues');
    expect(v.prereqs.map((p) => p.name)).toEqual(['Determinants', 'Vector spaces']);
    expect(v.recent.slice(0, 3).map((r) => r.title)).toEqual(['Eigenvalues Quiz', 'Determinants Quiz', 'Eigenvalues Quiz']);
    expect(v.recent.slice(0, 3).map((r) => r.chips.map((c) => c.delta))).toEqual([[15], [25], [10]]);
    expect(stopSummary('quizzes', THREAD_START_MASTERY)).toContain('42 percent, up 14 points this week, Eigenvalues up next');
  });

  it('finals: no due deck (the app keeps no review schedule), 52 in all, the final in 3 days', () => {
    const decks = finalsDecks();
    expect(decks.map((d) => d.kind)).toEqual(['all', 'set', 'set']);
    expect(decks[0].cards).toBe(52);
    expect(decks[1].name).toBe('Final review');
    expect(decks[1].cards).toBe(33);
    expect(decks[1].fact).toEqual({ text: 'Exam in 3 days', urgent: true });
    expect(decks[2].fact).toBeNull();
    expect(decks.some((d) => /due/i.test(`${d.meta} ${d.tag} ${d.name}`))).toBe(false);
    expect(stopSummary('finals', THREAD_START_MASTERY)).toContain('all 52 cards');
    expect(stopSummary('finals', THREAD_START_MASTERY, true)).toContain('Final review set of 33');
  });

  it('no line claims a review schedule, or that only a quiz moves mastery', () => {
    for (const s of STOPS) expect(s.line).not.toMatch(/forget|come back|due|only/i);
  });
});

describe('a phone’s map', () => {
  it('is MA 242 alone: four concepts, three quizzed, and its hub', () => {
    const { nodes, edges } = graphOn(STOP_DAY.map, 'sample-ma242');
    expect(nodes.filter((n) => n.is_subject_root).map((n) => n.course_id)).toEqual(['sample-ma242']);
    const concepts = nodes.filter((n) => !n.is_subject_root);
    expect(concepts.map((n) => n.name)).toEqual(['Vectors', 'Matrices', 'Vector spaces', 'Determinants']);
    expect(concepts.filter((n) => n.mastery_score > 0)).toHaveLength(3);
    expect(edges.every((e) => e.source.includes('ma242') && e.target.includes('ma242'))).toBe(true);
  });
});
