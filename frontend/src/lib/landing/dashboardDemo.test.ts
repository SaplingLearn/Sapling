import { describe, expect, it } from 'vitest';
import { buildTodayPlan, localDayKey } from '@/components/dashboard/TodayColumn';
import { courseProgressFor } from '@/components/graph/CoursesKey';
import { cardMastery, recentQuizzesFor } from '@/components/graph/concept/conceptModel';
import { graphUsesSkill } from '@/lib/levels';
import { DEMO_GREETING, DEMO_HOMEWORK, DEMO_OPENED, DEMO_OPENED_CHAT, DEMO_OPENED_COURSE, DEMO_QUOTE, dashboardDemo } from './dashboardDemo';

// A Wednesday afternoon, and a minute past midnight.
const AFTERNOON = new Date(2026, 11, 9, 15, 30).getTime();
const MIDNIGHT = new Date(2026, 11, 9, 0, 1).getTime();

function planAt(nowMs: number) {
  const demo = dashboardDemo(nowMs);
  const code = new Map(demo.courses.map((c) => [c.course_id, c.course_code]));
  return buildTodayPlan({
    sessions: demo.sessions,
    nodes: demo.nodes,
    assignments: demo.assignments,
    hasCourses: true,
    nowMs,
    courseLabel: (id) => (id ? code.get(id) ?? null : null),
    relTime: () => 'earlier',
  });
}

describe("Maya's dashboard", () => {
  const demo = dashboardDemo(AFTERNOON);
  const concepts = demo.nodes.filter((n) => !n.is_subject_root);

  it('has 51 concepts across 4 courses, 10 of them mastered', () => {
    expect(demo.courses.map((c) => c.course_code)).toEqual(['CS101', 'MATH210', 'BIO110', 'ENG150']);
    expect(concepts).toHaveLength(51);
    expect(demo.stats).toEqual({ streak: 7, total: 51, mastered: 10, learning: 15, struggling: 15, unexplored: 11 });
  });

  it("shows each course's share mastered as the Courses card does", () => {
    const pct = courseProgressFor(demo.courses, demo.nodes).map((e) => Math.round(e.progress * 100));
    expect(pct).toEqual([22, 18, 19, 0]);
  });

  it("is a skill graph, so the key reads the ladder's levels", () => {
    expect(graphUsesSkill(demo.nodes)).toBe(true);
  });

  it('links only concepts it has, each pair once', () => {
    const ids = new Set(demo.nodes.map((n) => n.id));
    const pairs = demo.edges.map((e) => `${e.source}>${e.target}`);
    for (const e of demo.edges) {
      expect(ids.has(e.source)).toBe(true);
      expect(ids.has(e.target)).toBe(true);
    }
    expect(new Set(pairs).size).toBe(pairs.length);
  });

  it("plans today as the app would: two things done and a deadline in two days", () => {
    for (const at of [AFTERNOON, MIDNIGHT]) {
      const plan = planAt(at);
      expect(plan.map((i) => [i.title, i.meta, i.done])).toEqual([
        ['Vectors', 'MATH210 · studied today', true],
        ['Quiz: Determinants', 'MATH210 · reviewed today', true],
        ['Homework 6: Recursion', 'CS101 · homework', false],
      ]);
      expect(plan[2].chip).toEqual({ label: '2D', tone: 'warn' });
    }
  });

  it('runs the streak through today, studied today', () => {
    for (const at of [AFTERNOON, MIDNIGHT]) {
      const d = dashboardDemo(at);
      const today = localDayKey(new Date(at));
      expect(d.xpDays.has(today as string)).toBe(true);
      expect(d.xpDays.size).toBe(7);
      const recursion = d.nodes.find((n) => n.id === DEMO_HOMEWORK);
      expect(localDayKey(recursion?.last_studied_at)).toBe(today);
      expect(Date.parse(recursion?.last_studied_at as string)).toBeLessThanOrEqual(at);
    }
  });

  it("gives the homework's concept its quizzes and sessions", () => {
    const recursion = demo.nodes.find((n) => n.id === DEMO_HOMEWORK) ?? null;
    expect(recursion?.name).toBe('Recursion');
    expect(cardMastery(recursion!, demo.nodes)).toBeCloseTo(0.19);
    expect(recentQuizzesFor(demo.attempts, [], recursion).map((a) => `${a.score}/${a.total}`)).toEqual(['3/5', '2/5']);
    expect(demo.sessions.filter((s) => s.topic === 'Recursion')).toHaveLength(2);
  });

  it("gives the opened concept's card a quiz and a session, and names its course", () => {
    const opened = demo.nodes.find((n) => n.id === DEMO_OPENED) ?? null;
    expect(opened?.name).toBe('Eigenvalues');
    expect(recentQuizzesFor(demo.attempts, [], opened).length).toBeGreaterThan(0);
    expect(demo.sessions.filter((s) => s.topic === 'Eigenvalues').length).toBeGreaterThan(0);
    expect(demo.courses.find((c) => c.course_id === opened?.course_id)?.course_code).toBe(DEMO_OPENED_COURSE);
  });

  it("fills the Tutor's sidebar: two plans in progress and the chats, the opened one first", () => {
    const { plans, chats } = demo.tutor;
    expect(plans.map((p) => [p.target.title, p.status, p.sessions.filter((s) => s.state === 'done').length, p.sessions.length])).toEqual([
      ['Midterm 2', 'active', 2, 4],
      ['Homework 6: Recursion', 'active', 1, 2],
    ]);
    for (const p of plans) {
      expect(p.sessions.filter((s) => s.state === 'next')).toHaveLength(1);
      expect(demo.courses.some((c) => c.course_id === p.course_id)).toBe(true);
      for (const id of p.concept_ids) expect(demo.nodes.some((n) => n.id === id)).toBe(true);
    }
    expect(plans[0].sessions.find((s) => s.state === 'next')?.concept_ids).toContain(DEMO_OPENED);
    expect(chats[0]).toMatchObject({ id: DEMO_OPENED_CHAT, title: 'Eigenvalues' });
    expect(chats.map((c) => c.title)).toEqual(['Eigenvalues', 'Vectors', 'Recursion', 'Eigenvalues', 'Recursion']);
    const times = chats.map((c) => Date.parse(c.when));
    expect([...times].sort((a, b) => b - a)).toEqual(times);
  });

  it('says nothing with a dash in it', () => {
    const words = JSON.stringify([DEMO_GREETING, DEMO_QUOTE, demo, planAt(AFTERNOON)]);
    expect(words).not.toMatch(/[–—]/);
  });
});
