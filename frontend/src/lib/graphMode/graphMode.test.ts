import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode } from "@/lib/data";
import type { EnrolledCourse } from "@/lib/api";
import { buildModel, joinNames, minutesLabel } from "./model";
import { atRisk, project } from "./forecast";
import { tierFor } from "@/lib/graph/nodeStyle";
import { ON_MAP, STAGES, isFading, stageOf } from "./status";
import { ST_LABEL, TC } from "@/components/study/studyModel";
import { routeTo, stopMinutes, traceChain, whatIf } from "./paths";
import { findBridges, normaliseName } from "./bridges";
import { examSlips, examsFrom } from "./exams";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

function node(id: string, course: string, p: number, extra: Partial<GraphNode> = {}): GraphNode {
  return {
    id, name: extra.name ?? id, subject: course, color: "#60842c", course_id: course,
    mastery_score: p, mastery_tier: tierFor(p), ...extra,
  };
}
const pre = (source: string, target: string): GraphEdge => ({ source, target, strength: 0.6, relationship_type: "prerequisite" });

// a → b → d, c → d, and a related edge that carries no order
const NODES: GraphNode[] = [
  node("root1", "cs1", 0, { is_subject_root: true, name: "CS 1" }),
  node("a", "cs1", 0.9, { last_studied_at: daysAgo(2) }),
  node("b", "cs1", 0.5, { last_studied_at: daysAgo(20) }),
  node("c", "cs1", 0.8, { last_studied_at: daysAgo(1) }),
  node("d", "cs1", 0),
  node("e", "cs1", 0),
];
const EDGES = [pre("a", "b"), pre("b", "d"), pre("c", "d"), { source: "a", target: "e", strength: 1, relationship_type: "related" as const }];

describe("buildModel", () => {
  const m = buildModel(NODES, EDGES, NOW);
  it("splits courses from concepts and follows only ordered edges", () => {
    expect(m.courses.get("cs1")?.rootId).toBe("root1");
    expect(m.concepts.has("root1")).toBe(false);
    expect(m.concepts.get("d")!.pre.sort()).toEqual(["b", "c"]);
    expect(m.concepts.get("e")!.pre).toEqual([]);
  });
  it("counts what lies further along and what is ready", () => {
    expect(m.concepts.get("a")!.desc).toBe(2);
    expect(m.concepts.get("a")!.down).toBe(2);
    expect(m.concepts.get("b")!.ready).toBe(true);
    expect(m.concepts.get("d")!.ready).toBe(false);
    expect(m.concepts.get("e")!.ready).toBe(true);
  });
  it("survives a prerequisite cycle", () => {
    const cyc = buildModel([node("x", "k", 0.2), node("y", "k", 0.2)], [pre("x", "y"), pre("y", "x")], NOW);
    expect(cyc.concepts.get("x")!.desc).toBe(1);
    expect(routeTo(cyc, "x")!.stops).toHaveLength(2);
  });
});

describe("forecast", () => {
  it("never changes a concept that was never studied", () => {
    expect(project({ p: 0.6, ago: null }, 30)).toBe(0.6);
  });
  it("forgets faster for weaker concepts", () => {
    const weak = project({ p: 0.5, ago: 10 }, 14) / 0.5;
    const strong = project({ p: 0.95, ago: 10 }, 14) / 0.95;
    expect(weak).toBeLessThan(strong);
  });
  it("flags a drop of a tier or ten points", () => {
    expect(atRisk({ p: 0.5, ago: 20 }, 14)).toBe(true);
    expect(atRisk({ p: 0.1, ago: 20 }, 14)).toBe(false);
  });
});

describe("stageOf", () => {
  const m = buildModel(NODES, EDGES, NOW);
  it("reads the Study page's status and derives the rest by its rules", () => {
    const a = m.concepts.get("a")!;
    expect(a.st).toBe("mastered");
    expect(stageOf(a)).toBe("mastered");
    expect(stageOf(a, true)).toBe("fading");
    expect(stageOf(m.concepts.get("b")!)).toBe("fading"); // learning, last seen 20 days ago
    expect(stageOf(m.concepts.get("e")!)).toBe("ready");
    expect(stageOf(m.concepts.get("d")!)).toBe("new");
    expect(isFading({ st: "new", ago: 30 })).toBe(false);
  });
  it("puts struggling first and reads this week's gain", () => {
    const g = buildModel([
      node("s", "k", 0.3, { last_studied_at: daysAgo(30) }),
      node("w", "k", 0.6, { last_studied_at: daysAgo(1), week_delta: 0.12 }),
      node("q", "k", 0.6, { last_studied_at: daysAgo(1), week_delta: 0.02 }),
    ], [], NOW);
    expect(stageOf(g.concepts.get("s")!)).toBe("review");
    expect(stageOf(g.concepts.get("w")!)).toBe("growing");
    expect(stageOf(g.concepts.get("q")!)).toBe("progress");
  });
  it("uses the Study page's labels and colours for the four statuses", () => {
    for (const st of ["mastered", "progress", "review", "new"] as const) {
      expect(STAGES[st].name).toBe(ST_LABEL[st]);
      expect(STAGES[st].bg).toBe(TC[st]);
    }
    expect(ON_MAP).toEqual(["review", "fading", "growing", "ready"]);
  });
});

describe("paths", () => {
  const m = buildModel(NODES, EDGES, NOW);
  it("traces the weakest link down", () => {
    expect(traceChain(m, "d")!.map((c) => c.id)).toEqual(["d", "b"]);
    expect(traceChain(m, "a")).toBeNull();
  });
  it("routes through unmastered prerequisites in build order", () => {
    const r = routeTo(m, "d")!;
    expect(r.stops.map((c) => c.id)).toEqual(["b", "d"]);
    expect(r.from?.id).toBe("a");
    expect(r.skipped.map((c) => c.id).sort()).toEqual(["a", "c"]);
    expect(r.total).toBe(stopMinutes(0.5) + stopMinutes(0));
  });
  it("what-if opens what the pretend unlocks", () => {
    const w = whatIf(m, new Set(["b"]));
    expect(w.opens.map((c) => c.id)).toEqual(["d"]);
    expect(w.courses[0].to).toBeGreaterThan(w.courses[0].from);
  });
});

describe("bridges", () => {
  it("matches names across courses, strong side first", () => {
    expect(normaliseName("Hash Sets!")).toBe(normaliseName("hash set"));
    const m = buildModel([
      node("r1", "cs1", 0.9, { name: "Recursion" }),
      node("r2", "cs2", 0.3, { name: "recursion" }),
      node("r3", "cs2", 0.85, { name: "Stacks" }),
      node("r4", "cs2", 0.1, { name: "Stack" }),
    ], [], NOW);
    const b = findBridges(m);
    expect(b).toHaveLength(1);
    expect([b[0].strong.id, b[0].weak.id]).toEqual(["r1", "r2"]);
  });
});

describe("exams", () => {
  const courses = [{ course_id: "cs1", course_name: "Intro" } as EnrolledCourse];
  it("reads upcoming exams off the calendar", () => {
    const row = (id: string, title: string, due_date: string, assignment_type?: string) =>
      ({ id, user_id: "u", title, course_name: "Intro", due_date, assignment_type });
    const ex = examsFrom([
      row("1", "Final", "2026-12-15", "other"),
      row("2", "HW 3", "2026-12-05", "homework"),
      row("3", "Old", "2026-11-01", "exam"),
      row("4", "Final draft of essay", "2026-12-06", "other"),
      row("5", "Unit test", "2026-12-08", "exam"),
    ], courses, new Date(2026, 11, 3, 9));
    expect(ex.map((e) => [e.title, e.days])).toEqual([["Unit test", 5], ["Final", 12]]);
  });
  it("lists what slips the most before it", () => {
    const m = buildModel(NODES, EDGES, NOW);
    const rows = examSlips(m, { id: "1", title: "Final", courseId: "cs1", due: new Date(), days: 12 });
    expect(rows[0].concept.id).toBe("b");
    expect(rows[0].then).toBeLessThan(rows[0].now);
  });
});

describe("copy helpers", () => {
  it("joins names and labels minutes", () => {
    expect(joinNames(["A", "B", "C"])).toBe("A, B and C");
    expect(minutesLabel(90)).toBe("1h 30m");
    expect(minutesLabel(45)).toBe("45 min");
  });
});
