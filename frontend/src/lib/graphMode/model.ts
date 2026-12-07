/**
 * Graph Mode's view of the knowledge graph (docs/design/graph-mode.md).
 *
 * The dashboard graph draws concepts; Graph Mode also has to answer questions
 * about how they depend on each other: what a concept rests on, what it leads
 * to, whether it is ready to learn now. This builds that once per load from
 * the same `/api/graph` payload every other screen reads. Pure functions only.
 *
 * Direction: a `prerequisite` or `builds_on` edge runs from the foundation
 * (`source`) to the concept that needs it (`target`), as the concept-edges
 * agent writes them (`backend/agents/concept_edges.py`). `related` and
 * `part_of` edges carry no order and are ignored here.
 */
import type { GraphEdge, GraphNode } from "@/lib/data";
import { TIER, daysSinceStudied, type Status } from "@/components/study/studyModel";
import { BAND_DEVELOP_MAX } from "@/lib/levels";

/** Skill at or above this counts as solid: Proficient, the top level of the
 *  one ladder (`lib/levels.ts`; the server's twin is `learning.params`). */
export const MASTERED = BAND_DEVELOP_MAX;
const FOUNDATION: ReadonlySet<string> = new Set(["prerequisite", "builds_on"]);

export type Concept = {
  id: string;
  name: string;
  courseId: string;
  color: string;
  /** Mastery, 0..1. */
  p: number;
  /** The Study page's status for it, from the server's tier (studyModel `TIER`). */
  st: Status;
  /** Mastery change over the last 7 days (0..1 units), as the Study page reads it. */
  weekDelta: number;
  /** Whole days since it was last studied; null when it never was. */
  ago: number | null;
  /** Ids of the concepts it rests on. */
  pre: string[];
  /** Ids of the concepts that rest on it. */
  post: string[];
  /** How many concepts lie further along (every descendant). */
  desc: number;
  /** How many of those are not mastered yet. */
  down: number;
  /** Not mastered, and everything it rests on is (the Study page's "no gap"). */
  ready: boolean;
};

export type Course = { id: string; name: string; color: string; rootId: string };

export type GraphModel = {
  concepts: Map<string, Concept>;
  courses: Map<string, Course>;
};

/** Local days since it was studied (the Study page's count); null when never. */
function daysSince(iso: string | undefined, now: number): number | null {
  if (!iso || Number.isNaN(Date.parse(iso))) return null;
  return daysSinceStudied(iso, new Date(now));
}

/** Every id reachable from `start` along `key`, never `start` itself, cycle-safe. */
export function walk(model: GraphModel, start: string, key: "pre" | "post"): Concept[] {
  const seen = new Set<string>([start]);
  const out: Concept[] = [];
  const stack = [...(model.concepts.get(start)?.[key] ?? [])];
  while (stack.length) {
    const id = stack.pop()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const c = model.concepts.get(id);
    if (!c) continue;
    out.push(c);
    stack.push(...c[key]);
  }
  return out;
}

function linkFoundations(concepts: Map<string, Concept>, edges: GraphEdge[]): void {
  for (const e of edges) {
    if (!FOUNDATION.has(e.relationship_type ?? "")) continue;
    const a = concepts.get(e.source);
    const b = concepts.get(e.target);
    if (!a || !b || a === b || b.pre.includes(a.id)) continue;
    b.pre.push(a.id);
    a.post.push(b.id);
  }
}

export function buildModel(nodes: GraphNode[], edges: GraphEdge[], now = Date.now()): GraphModel {
  const concepts = new Map<string, Concept>();
  const courses = new Map<string, Course>();
  for (const n of nodes) {
    if (n.is_subject_root) {
      courses.set(n.course_id || n.id, { id: n.course_id || n.id, name: n.name, color: n.color, rootId: n.id });
      continue;
    }
    concepts.set(n.id, {
      id: n.id, name: n.name, courseId: n.course_id, color: n.color,
      p: Math.max(0, Math.min(1, n.mastery_score || 0)),
      st: TIER[n.mastery_tier] ?? "new",
      weekDelta: typeof n.week_delta === "number" ? n.week_delta : 0,
      ago: daysSince(n.last_studied_at, now),
      pre: [], post: [], desc: 0, down: 0, ready: false,
    });
  }
  linkFoundations(concepts, edges);
  const model = { concepts, courses };
  for (const c of concepts.values()) {
    const further = walk(model, c.id, "post");
    c.desc = further.length;
    c.down = further.filter((x) => x.st !== "mastered").length;
    c.ready = c.st !== "mastered" && c.pre.every((id) => concepts.get(id)?.st === "mastered");
  }
  return model;
}

export const pct = (p: number) => Math.round(p * 100);

export function joinNames(names: string[]): string {
  if (names.length < 2) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

export function minutesLabel(m: number): string {
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
}
