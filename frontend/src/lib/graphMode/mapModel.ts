/**
 * Graph Mode's concepts, as the server answered them
 * (`GET /api/graph-mode/{id}/map`, `backend/services/graph_mode/map.py`).
 *
 * Nothing here decides anything: a concept's status, what it needs and
 * unlocks, whether it is ready, how far it leads and which tools answer for it
 * all arrive computed. This only indexes them by id, and turns the tools'
 * answers (ids) back into concepts so the copy and the canvas can read names.
 *
 * `MapConcept` extends the dashboard card's `Concept` (`model.ts`), so the
 * copy in `messages.ts` reads either.
 */
import { TIER } from "@/components/study/studyModel";
import type { GraphNode } from "@/lib/data";
import type { Concept, Course } from "./model";
import type { Stage } from "./status";
import type { ConceptExtras, MapTool, ServerSignal } from "./types";

export type MapConcept = Concept & {
  stage: Stage;
  /** One sentence on why it wears that status, from the server. */
  reason: string;
  signals: ServerSignal[];
  slip: ConceptExtras["slip"];
  tools: readonly MapTool[];
};

export type MapModel = {
  concepts: Map<string, MapConcept>;
  courses: Map<string, Course>;
};

type Drawn = GraphNode & Partial<ConceptExtras>;

/**
 * Index the map's nodes. A node without the server's fields (the dashboard's
 * last graph, drawn while this screen's own read is in flight) gets blanks:
 * its tier's status, no links, no tools. Nothing is derived for it.
 */
export function mapModel(nodes: GraphNode[]): MapModel {
  const concepts = new Map<string, MapConcept>();
  const courses = new Map<string, Course>();
  for (const raw of nodes) {
    const n = raw as Drawn;
    if (n.is_subject_root) {
      courses.set(n.course_id || n.id, { id: n.course_id || n.id, name: n.name, color: n.color, rootId: n.id });
      continue;
    }
    const st = TIER[n.mastery_tier] ?? "new";
    concepts.set(n.id, {
      id: n.id,
      name: n.name,
      courseId: n.course_id,
      color: n.color,
      p: Math.max(0, Math.min(1, n.mastery_score || 0)),
      st,
      weekDelta: typeof n.week_delta === "number" ? n.week_delta : 0,
      ago: n.ago ?? null,
      pre: n.needs ?? [],
      post: n.unlocks ?? [],
      desc: n.further ?? 0,
      down: n.further_open ?? 0,
      ready: n.ready ?? false,
      stage: n.stage ?? st,
      reason: n.stage_reason ?? "",
      signals: n.signals ?? [],
      slip: n.slip ?? null,
      tools: n.tools ?? [],
    });
  }
  return { concepts, courses };
}

/** Ids → the concepts on this map, dropping any the map no longer holds. */
export function conceptsFor(model: MapModel, ids: readonly string[]): MapConcept[] {
  const out: MapConcept[] = [];
  for (const id of ids) {
    const c = model.concepts.get(id);
    if (c) out.push(c);
  }
  return out;
}

/** Everything `id` rests on (`pre`) or leads to (`post`), never itself, cycle-safe. */
export function reach(model: MapModel, id: string, key: "pre" | "post"): MapConcept[] {
  const seen = new Set<string>([id]);
  const out: MapConcept[] = [];
  const stack = [...(model.concepts.get(id)?.[key] ?? [])];
  while (stack.length) {
    const next = stack.pop()!;
    if (seen.has(next)) continue;
    seen.add(next);
    const c = model.concepts.get(next);
    if (!c) continue;
    out.push(c);
    stack.push(...c[key]);
  }
  return out;
}

/** `POST …/route`, as concepts. */
export type Route = {
  to: MapConcept;
  stops: MapConcept[];
  /** Minutes per stop, in the stops' order. */
  minutes: number[];
  total: number;
  /** The mastered concept the first stop rests on, if any. */
  from: MapConcept | null;
  skipped: MapConcept[];
};

export type RouteAnswer = {
  stops: { id: string; minutes: number }[];
  total_minutes: number;
  from_id: string | null;
  skipped_ids: string[];
};

export function resolveRoute(model: MapModel, targetId: string, answer: RouteAnswer): Route | null {
  const to = model.concepts.get(targetId);
  const known = answer.stops.filter((s) => model.concepts.has(s.id));
  if (!to || !known.length) return null;
  return {
    to,
    stops: known.map((s) => model.concepts.get(s.id)!),
    minutes: known.map((s) => s.minutes),
    total: answer.total_minutes,
    from: (answer.from_id && model.concepts.get(answer.from_id)) || null,
    skipped: conceptsFor(model, answer.skipped_ids),
  };
}

/** `POST …/what-if`, as concepts. */
export type WhatIf = {
  picked: MapConcept[];
  opens: MapConcept[];
  /** Each touched course's average, before and after (0..1). */
  courses: { courseId: string; from: number; to: number }[];
};

export type WhatIfAnswer = {
  opens: string[];
  course_avgs: { course_id: string; before: number; after: number }[];
};

export function resolveWhatIf(model: MapModel, pickedIds: readonly string[], answer: WhatIfAnswer | null): WhatIf {
  return {
    picked: conceptsFor(model, pickedIds),
    opens: conceptsFor(model, answer?.opens ?? []),
    courses: (answer?.course_avgs ?? []).map((c) => ({ courseId: c.course_id, from: c.before, to: c.after })),
  };
}
