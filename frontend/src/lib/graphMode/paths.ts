/**
 * The three Graph Mode tools that follow prerequisite links:
 *
 *  - trace:   why am I stuck on X? Follow the weakest unmastered prerequisite
 *             down until everything underneath holds.
 *  - route:   directions to X. Every unmastered concept X rests on, in the
 *             order they build, then X itself, with a rough time per stop.
 *  - what-if: pretend some concepts are mastered; which concepts would that
 *             unlock, and how would each course's average move?
 *
 * Pure functions over `GraphModel`.
 */
import { MASTERED, walk, type Concept, type GraphModel } from "./model";

const get = (m: GraphModel, id: string) => m.concepts.get(id);
const pres = (m: GraphModel, c: Concept) => c.pre.map((id) => get(m, id)).filter((x): x is Concept => !!x);

/** From `id` down its weakest unmastered prerequisites; null when nothing under it is weak. */
export function traceChain(m: GraphModel, id: string): Concept[] | null {
  const start = get(m, id);
  if (!start) return null;
  const chain = [start];
  let cur = start;
  for (;;) {
    const weakest = pres(m, cur).filter((x) => x.p < MASTERED).sort((a, b) => a.p - b.p)[0];
    if (!weakest || chain.includes(weakest)) break;
    chain.push(weakest);
    cur = weakest;
  }
  return chain.length > 1 ? chain : null;
}

/** Rough minutes for one stop: further from solid takes longer; 5-minute steps, at least 5. */
export function stopMinutes(p: number): number {
  return Math.max(5, Math.round(((0.8 - p) * 40 + 5) / 5) * 5);
}

export type Route = {
  to: Concept;
  stops: Concept[];
  minutes: number[];
  total: number;
  /** The strongest mastered concept the first stop rests on: where the route starts from. */
  from: Concept | null;
  /** Prerequisites already solid, which the route skips. */
  skipped: Concept[];
};

export function routeTo(m: GraphModel, id: string): Route | null {
  const to = get(m, id);
  if (!to) return null;
  const depthMemo = new Map<string, number>();
  const depth = (c: Concept, onPath: Set<string> = new Set()): number => {
    const known = depthMemo.get(c.id);
    if (known != null) return known;
    if (onPath.has(c.id)) return 0; // a cycle in the data: stop, don't recurse forever
    onPath.add(c.id);
    const d = pres(m, c).reduce((acc, x) => Math.max(acc, depth(x, onPath) + 1), 0);
    onPath.delete(c.id);
    depthMemo.set(c.id, d);
    return d;
  };
  const under = walk(m, id, "pre");
  const stops = [...under.filter((x) => x.p < MASTERED), to]
    .sort((a, b) => depth(a) - depth(b) || b.p - a.p || (a.id < b.id ? -1 : 1));
  const minutes = stops.map((s) => stopMinutes(s.p));
  const from = pres(m, stops[0]).filter((x) => x.p >= MASTERED).sort((a, b) => b.p - a.p)[0] ?? null;
  return {
    to, stops, minutes, from,
    total: minutes.reduce((a, b) => a + b, 0),
    skipped: under.filter((x) => x.p >= MASTERED),
  };
}

export type WhatIf = {
  picked: Concept[];
  /** Concepts that would become ready to learn. */
  opens: Concept[];
  /** Each touched course's average mastery now and with the pretend. */
  courses: { courseId: string; from: number; to: number }[];
};

/** Pretending lifts a concept to at least 0.8 (solid, with room above). */
const PRETEND = 0.8;

export function whatIf(m: GraphModel, pretend: ReadonlySet<string>): WhatIf {
  const eff = (c: Concept) => (pretend.has(c.id) ? Math.max(PRETEND, c.p) : c.p);
  const all = [...m.concepts.values()];
  const picked = all.filter((c) => pretend.has(c.id));
  const opens = all.filter((c) =>
    !pretend.has(c.id) && !c.ready && c.p < MASTERED && c.pre.length > 0 &&
    pres(m, c).every((x) => eff(x) >= MASTERED));
  const courseIds = [...new Set(picked.map((c) => c.courseId))];
  const courses = courseIds.map((courseId) => {
    const own = all.filter((c) => c.courseId === courseId);
    const avg = (f: (c: Concept) => number) => own.reduce((a, c) => a + f(c), 0) / own.length;
    return { courseId, from: avg((c) => c.p), to: avg(eff) };
  });
  return { picked, opens, courses };
}
