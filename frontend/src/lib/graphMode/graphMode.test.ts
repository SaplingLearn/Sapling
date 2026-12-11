import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { buildModel, joinNames, minutesLabel } from "./model";
import { LEVEL_TIER, levelFor } from "@/lib/levels";
import { ON_MAP, STAGES, isFading, stageOf } from "./status";
import { TC, stLabel } from "@/components/study/studyModel";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

/** A map node: on the learner model's skill, as the server sends it (0 = not started). */
function node(id: string, course: string, p: number, extra: Partial<GraphNode> = {}): GraphNode {
  return {
    id, name: extra.name ?? id, subject: course, color: "#60842c", course_id: course,
    mastery_score: p, mastery_tier: LEVEL_TIER[levelFor(p > 0 ? p : null)], ...extra,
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
    expect(cyc.concepts.get("y")!.desc).toBe(1);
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
  it("puts getting started first and reads this week's gain", () => {
    const g = buildModel([
      node("s", "k", 0.2, { last_studied_at: daysAgo(30) }),
      node("w", "k", 0.6, { last_studied_at: daysAgo(1), week_delta: 0.12 }),
      node("q", "k", 0.6, { last_studied_at: daysAgo(1), week_delta: 0.02 }),
    ], [], NOW);
    expect(stageOf(g.concepts.get("s")!)).toBe("review");
    expect(stageOf(g.concepts.get("w")!)).toBe("growing");
    expect(stageOf(g.concepts.get("q")!)).toBe("progress");
  });
  it("uses the Study page's ladder words and colours for the four statuses", () => {
    for (const st of ["mastered", "progress", "review", "new"] as const) {
      expect(STAGES[st].name).toBe(stLabel(st, true));
      expect(STAGES[st].bg).toBe(TC[st]);
    }
    expect(["mastered", "progress", "review", "new"].map((st) => STAGES[st as "new"].name)).toEqual([
      "Proficient", "Developing", "Getting started", "Not started",
    ]);
    // The sentences quote the ladder's cuts (30% and 80%), never the old 45/75.
    expect(STAGES.review.why(true)).toBe("Studied, but still under 30%. Focus on it to improve.");
    expect(STAGES.progress.why(true)).toBe("Started, between 30% and 80%.");
    expect(STAGES.mastered.why(true)).toBe("80% or more.");
    expect(ON_MAP).toEqual(["review", "fading", "growing", "ready"]);
  });
});

describe("copy helpers", () => {
  it("joins names and labels minutes", () => {
    expect(joinNames(["A", "B", "C"])).toBe("A, B and C");
    expect(minutesLabel(90)).toBe("1h 30m");
    expect(minutesLabel(45)).toBe("45 min");
  });
});
