import { describe, expect, it } from 'vitest';
import { buildTodayPlan } from '@/components/dashboard/TodayColumn';
import { goalStats } from '@/components/study/dailyGoalModel';
import { ACTIVITY_BADGES, EARNED } from '@/lib/landing/slots/screens-c/badges';
import { DAILY } from '@/lib/landing/slots/screens-c/daily';
import { LIBRARY_VIEWS } from '@/lib/landing/slots/screens-c/library';
import { examRoadmap } from '@/lib/landing/slots/screens-c/roadmap';
import { EXAM_2, MA242, TODAY } from '@/lib/landing/slots/screens-c/semester';
import { EXAM_2_CONCEPTS, examReadiness } from '@/lib/landing/slots/screens-c/study';
import { todayProps } from '@/lib/landing/slots/screens-c/today';
import { RECORDED_RUN } from '@/lib/landing/bodies/stage/story';
import { THREAD_START_MASTERY } from '@/lib/landing/thread';
import { nearestIndex, railKey, stepIndex } from './railMath';
import { TILES } from './tiles';

describe('the rail’s arithmetic', () => {
  const starts = [0, 716, 1108, 1824, 1824];

  it('finds the tile nearest a scroll position', () => {
    expect(nearestIndex(starts, 0)).toBe(0);
    expect(nearestIndex(starts, 900)).toBe(1);
    expect(nearestIndex(starts, 1700)).toBe(3);
  });

  it('pages one tile at a time and stops at the ends', () => {
    expect(stepIndex(starts, 0, 1)).toBe(1);
    expect(stepIndex(starts, 716, 1)).toBe(2);
    expect(stepIndex(starts, 1824, 1)).toBe(4);
    expect(stepIndex(starts, 1824, -1)).toBe(2);
    expect(stepIndex(starts, 0, -1)).toBe(0);
    // Part way between two tiles: on goes to the next, back to the one passed.
    expect(stepIndex(starts, 900, 1)).toBe(2);
    expect(stepIndex(starts, 900, -1)).toBe(1);
  });

  it('takes the arrows, Home and End, and leaves every other key alone', () => {
    expect(railKey('ArrowRight')).toBe('next');
    expect(railKey('ArrowLeft')).toBe('prev');
    expect(railKey('Home')).toBe('first');
    expect(railKey('End')).toBe('last');
    expect(railKey('Tab')).toBeNull();
    expect(railKey('ArrowDown')).toBeNull();
  });
});

describe('the tiles', () => {
  it('mix three widths, the largest first and a wide one next, never three of a size in a row', () => {
    const sizes = TILES.map((t) => t.size);
    expect(sizes.slice(0, 2)).toEqual(['hero', 'wide']);
    expect(sizes.filter((s) => s === 'hero')).toHaveLength(1);
    expect(new Set(sizes)).toEqual(new Set(['hero', 'wide', 'narrow']));
    sizes.forEach((s, i) => expect(i < 2 || s !== sizes[i - 1] || s !== sizes[i - 2]).toBe(true));
  });

  it('lead each caption with one short sentence, in sentence case', () => {
    for (const t of TILES) {
      expect(t.lead).toMatch(/^[A-Z][a-z’' ]+\.$/);
      expect(t.lead.split(' ').length).toBeLessThanOrEqual(5);
      expect(`${t.lead} ${t.line}`.length).toBeLessThanOrEqual(110);
    }
  });

  it('never promise a review schedule the app does not have', () => {
    for (const t of TILES) expect(`${t.line} ${t.summary}`).not.toMatch(/\bdue\b|come back|before you forget/i);
  });
});

describe('the rail’s day', () => {
  it('is the stage’s Saturday, three days before Exam 2, in Fall 2026', () => {
    expect([TODAY.getFullYear(), TODAY.getMonth() + 1, TODAY.getDate(), TODAY.getDay()]).toEqual([2026, 10, 17, 6]);
    expect(EXAM_2.iso).toBe('2026-10-20');
    expect(MA242).toMatchObject({ course_id: 'sample-ma242', course_code: 'MA 242', term: 'Fall 2026' });
    for (const { doc } of LIBRARY_VIEWS) expect(doc.created_at.slice(0, 7)).toMatch(/^2026-(09|10)$/);
  });
});

describe('the rail’s fixtures', () => {
  it('reads Exam 2’s readiness by the hub’s own rule, the quiz’s change the week’s only one', () => {
    // Until the visitor has a result, the recording's Saturday: Eigenvalues
    // at 61%, (78 + 60 + 50 + 61 + 0) / 5 = 50%, and +30 points on one of
    // five concepts this week.
    const recorded = examReadiness(THREAD_START_MASTERY);
    expect(recorded.label).toBe('Ready for Exam 2');
    expect(recorded.note).toBeNull();
    expect(recorded.concepts.map((c) => c.name).sort()).toEqual([...EXAM_2_CONCEPTS].sort());
    expect(recorded.concepts.find((c) => c.name === 'Eigenvalues')?.m).toBe(Math.round(RECORDED_RUN.after * 100));
    expect(recorded.ready).toEqual({ pct: 50, trend: 6 });
    const slipped = examReadiness(0.2);
    expect(slipped.ready.pct).toBe(42);
  });

  it('marks what Eigenvalues needs and unlocks on the roadmap, as the summary says', () => {
    const { columns, scope } = examRoadmap(THREAD_START_MASTERY);
    expect(scope?.ids.size).toBe(5);
    const tiles = columns.flatMap((c) => c.shown);
    const rel = (name: string) => tiles.find((x) => x.t.name === name);
    expect(rel('Determinants')?.rel).toBe('Needed First');
    expect(rel('Vector spaces')?.rel).toBe('Needed First');
    expect(rel('Diagonalization')?.rel).toBe('Unlocks');
    expect(rel('Orthogonality')?.dim).toBe(true);
    expect(rel('Eigenvalues')?.isSel).toBe(true);
  });

  it('plans Saturday from the loop: the quiz ticked, Wednesday’s session to resume, no deadline yet', () => {
    const p = todayProps(THREAD_START_MASTERY);
    const plan = buildTodayPlan(p);
    expect(plan.map((i) => [i.title, i.meta, i.done])).toEqual([
      ['Quiz: Eigenvalues', 'MA 242 · reviewed today', true],
      ['Resume Eigenvalues', 'MA 242 · left off 3d ago', false],
    ]);
    expect(p.stats.streak).toBe(6);
  });

  it('adds the daily goal up by the backend’s rules, as the summary says', () => {
    const s = goalStats(DAILY);
    for (const d of DAILY.days) expect(d.minutes).toBe(d.quiz + d.flashcards + d.tutor);
    expect([s.done, s.goal, s.hit, s.pastDays]).toEqual([22, 30, 2, 6]);
    expect(s.today).toMatchObject({ quiz: 6, flashcards: 16, tutor: 0 });
    expect(TILES.find((t) => t.key === 'daily')?.summary).toContain('22 of a 30-minute goal');
  });

  it('shows the live Activity badges, two earned, On Fire one day short', () => {
    expect(ACTIVITY_BADGES).toHaveLength(9);
    expect(EARNED.size).toBe(2);
    expect(ACTIVITY_BADGES.find((a) => a.slug === 'on-fire')?.progress).toEqual({ current: 6, target: 7 });
    expect(todayProps(THREAD_START_MASTERY).stats.streak).toBe(6);
  });
});
