import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { capStageGraph, isReady, keptAround } from "./stageCap";

const node = (id: string, course = "c1", tier: GraphNode["mastery_tier"] = "learning", extra: Partial<GraphNode> = {}): GraphNode => ({
  id, name: id, subject: "CS", color: "#4f6bed", mastery_tier: tier, mastery_score: 0.4, course_id: course, ...extra,
});
const edge = (source: string, target: string): GraphEdge => ({ source, target, strength: 1 });
const ids = (nodes: GraphNode[]) => nodes.map((n) => n.id);

describe("capStageGraph", () => {
  it("draws everything for a course under the cap, and says nothing", () => {
    const nodes = [node("a"), node("b")];
    const capped = capStageGraph(nodes, [edge("a", "b")], { limit: 3 });
    expect(ids(capped.nodes)).toEqual(["a", "b"]);
    expect(capped).toMatchObject({ total: 2, shown: 2, capable: false });
  });

  it("caps each course on its own, the ones not yet Proficient first, in graph order", () => {
    const nodes = [node("a", "c1", "mastered"), node("b"), node("c"), node("d"), node("x", "c2"), node("y", "c2")];
    const capped = capStageGraph(nodes, [], { limit: 2 });
    expect(ids(capped.nodes)).toEqual(["b", "c", "x", "y"]);
    expect(capped).toMatchObject({ total: 6, shown: 4, capable: true });
  });

  it("always keeps a course's root, and the open concept with its neighbours", () => {
    const nodes = [node("root", "c1", "learning", { is_subject_root: true }), node("a"), node("b"), node("c"), node("d")];
    const edges = [edge("root", "a"), edge("c", "d"), edge("a", "b")];
    const capped = capStageGraph(nodes, edges, { limit: 1, keepId: "d" });
    expect(ids(capped.nodes)).toEqual(["root", "a", "c", "d"]);
    // An edge to a hidden concept goes with it.
    expect(capped.edges).toEqual([edge("root", "a"), edge("c", "d")]);
  });

  it("draws every concept once expanded", () => {
    const nodes = [node("a"), node("b"), node("c")];
    const capped = capStageGraph(nodes, [], { limit: 1, expanded: true });
    expect(ids(capped.nodes)).toEqual(["a", "b", "c"]);
    expect(capped).toMatchObject({ shown: 3, capable: true });
  });

  it("reads an edge end d3 replaced with its node", () => {
    const nodes = [node("a"), node("b"), node("c")];
    const mutated = { source: { id: "a" }, target: { id: "c" }, strength: 1 } as unknown as GraphEdge;
    expect(keptAround("a", [mutated])).toEqual(["a", "c"]);
    expect(capStageGraph(nodes, [mutated], { limit: 1, keepId: "a" }).edges).toEqual([mutated]);
  });
});

describe("isReady", () => {
  it("is the ladder's top band on a skill graph, else the map's top tier", () => {
    expect(isReady(node("a", "c1", "mastered"))).toBe(true);
    expect(isReady(node("a", "c1", "learning"))).toBe(false);
    expect(isReady(node("a", "c1", "learning", { skill: 0.95 }))).toBe(true);
    expect(isReady(node("a", "c1", "mastered", { skill: null }))).toBe(false);
  });
});
