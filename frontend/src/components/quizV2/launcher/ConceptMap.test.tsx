// @vitest-environment jsdom
/**
 * The quiz home's concept map over the concept cap (lib/conceptCap.ts): it
 * draws CONCEPTS_SHOWN, every lit one kept, the rest least ready first, and
 * says so with a Show all.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import React from "react";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

const seen = vi.hoisted(() => ({ props: [] as Record<string, unknown>[] }));
vi.mock("@/components/graph/KnowledgeGraph", () => ({
  KnowledgeGraph: (props: Record<string, unknown>) => {
    seen.props.push(props);
    return <div data-testid="kg" />;
  },
}));

import { ConceptMap, rankedTiles } from "./ConceptMap";
import type { ConceptGraphData } from "./useLauncherData";

type GraphNode = ConceptGraphData["nodes"][number];
type GraphEdge = ConceptGraphData["edges"][number];

const tile = (i: number, mastery: number): QuizV2ConceptTile => ({ concept_id: `c${i}`, name: `C${i}`, mastery, stale: false, need: 0 });
const node = (id: string) => ({ id, name: id, course_id: "k", mastery_score: 0, mastery_tier: "unexplored" }) as unknown as GraphNode;
const edge = (source: string, target: string) => ({ source, target, strength: 0.5 }) as unknown as GraphEdge;

// c0..c9 Proficient, c10..c29 not.
const TILES = Array.from({ length: 30 }, (_, i) => tile(i, i < 10 ? 0.95 : 0.1));
const GRAPH = { nodes: TILES.map((t) => node(t.concept_id)), edges: TILES.slice(1).map((t, i) => edge(TILES[i].concept_id, t.concept_id)) };

let observed: (() => void) | null = null;
beforeEach(() => {
  seen.props = [];
  vi.stubGlobal("ResizeObserver", class {
    constructor(private cb: (e: { contentRect: { width: number; height: number } }[]) => void) {}
    observe() { observed = () => this.cb([{ contentRect: { width: 400, height: 300 } }]); }
    disconnect() {}
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); observed = null; });

describe("the quiz home's concept map", () => {
  it("ranks the tiles least ready first, each group in the home's order", () => {
    expect(rankedTiles(TILES).slice(0, 2).map((t) => t.concept_id)).toEqual(["c10", "c11"]);
    expect(rankedTiles(TILES).at(-1)!.concept_id).toBe("c9");
  });

  it("draws 20 with the lit ones kept, links only between drawn ones, and offers the rest", () => {
    render(<ConceptMap tiles={TILES} graph={GRAPH} lit={new Set(["c3"])} tone="start" caption="This quiz" />);
    act(() => observed!());
    const drawn = seen.props.at(-1) as { nodes: GraphNode[]; edges: GraphEdge[] };
    const ids = drawn.nodes.map((n) => n.id);
    expect(ids).toHaveLength(21);
    expect(ids).toContain("c3");
    expect(ids).not.toContain("c0");
    for (const e of drawn.edges) expect(ids).toEqual(expect.arrayContaining([e.source, e.target]));
    expect(screen.getByTestId("quiz-v2-concept-cap").textContent).toMatch(/^Showing 21 of 30 concepts/);
    act(() => screen.getByTestId("quiz-v2-concept-cap-toggle").click());
    expect((seen.props.at(-1) as { nodes: GraphNode[] }).nodes).toHaveLength(30);
  });

  it("says nothing for a course under the cap", () => {
    render(<ConceptMap tiles={TILES.slice(0, 5)} graph={GRAPH} lit={new Set()} tone="start" caption="This quiz" />);
    expect(screen.queryByTestId("quiz-v2-concept-cap")).toBeNull();
  });
});
