import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildTodayPlan } from '@/components/dashboard/TodayColumn';
import { goalStats } from '@/components/study/dailyGoalModel';
import { DAILY } from '@/lib/landing/slots/screens-c/daily';
import { LIBRARY_VIEWS } from '@/lib/landing/slots/screens-c/library';
import { examRoadmap } from '@/lib/landing/slots/screens-c/roadmap';
import { EXAM_2, MA242, TODAY } from '@/lib/landing/slots/screens-c/semester';
import { EXAM_2_CONCEPTS } from '@/lib/landing/slots/screens-c/study';
import { todayProps } from '@/lib/landing/slots/screens-c/today';
import { THREAD_START_MASTERY } from '@/lib/landing/thread';
import { CARRY, nearestIndex, railKey, settleIndex, stepIndex } from './railMath';
import { LIBRARY_GRID, TILES } from './tiles';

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

  it('settles a drag on a tile, and a deliberate one never back where it began', () => {
    // A long throw lands nearest its end.
    expect(settleIndex(starts, 0, 1000)).toBe(2);
    // A short drag (under CARRY) goes back.
    expect(settleIndex(starts, 0, CARRY - 10)).toBe(0);
    // Past CARRY but nearer the start: on to the next tile, either way.
    expect(settleIndex(starts, 0, 250)).toBe(1);
    expect(settleIndex(starts, 1108, 1108 - 200)).toBe(1);
    expect(settleIndex(starts, 716, 716 + 120)).toBe(2);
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
  it('mix three widths, the roadmap first, never two of a size in a row', () => {
    const sizes = TILES.map((t) => t.size);
    expect(TILES[0].key).toBe('roadmap');
    expect(sizes).toEqual(['feature', 'narrow', 'wide', 'narrow']);
    sizes.forEach((s, i) => expect(i === 0 || s !== sizes[i - 1]).toBe(true));
  });

  it('say only what the dashboard’s plan does: no deadline it does not show', () => {
    // Exam 2 is ~85 hours out on Saturday morning, past the plan's 72-hour
    // window (TodayColumn DUE_SOON_DAYS), so the caption names no deadline.
    const today = TILES.find((t) => t.key === 'today');
    expect(today?.line).toMatch(/ticked off/);
    expect(today?.line).not.toMatch(/deadline|weakest|three days/);
  });

  it('vary the plates’ heights, and crop at least two pieces off their edges', () => {
    const heights = TILES.map((t) => /sm:h-\[(\d+)px\]/.exec(t.ground)?.[1]);
    expect(new Set(heights).size).toBe(TILES.length);
    expect(TILES.filter((t) => t.layout !== 'centre').length).toBeGreaterThanOrEqual(2);
  });

  it('draw the Library’s cards no narrower than the app does', () => {
    // components/library/LibraryBody's grid: minmax(<app>px, 1fr), gap-6.
    const body = readFileSync(resolve(__dirname, '../../../../../../library/LibraryBody.tsx'), 'utf8');
    const app = Number(/minmax\((\d+)px/.exec(body)?.[1]);
    const ours = Number(/repeat\(3,_(\d+)px\)/.exec(LIBRARY_GRID)?.[1]);
    expect(app).toBeGreaterThan(0);
    expect(ours).toBeGreaterThanOrEqual(app);
    expect(LIBRARY_GRID).toContain('gap-6');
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
    expect(tiles.map((x) => x.t.name).sort()).toEqual([...EXAM_2_CONCEPTS].sort());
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
});
