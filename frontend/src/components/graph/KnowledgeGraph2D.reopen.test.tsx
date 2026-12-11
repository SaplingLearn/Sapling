// @vitest-environment jsdom
/**
 * `openOn` (Graph Mode's Exit, build spec "The transition"): back on the
 * dashboard, the graph opens with the pan, zoom and node places recorded at
 * the click, so the morph lands on the graph that is actually drawn. Without
 * one (every other visit), or drawn at another size, it plans as always. And
 * the colour modes are main's outside Graph Mode: in mastery mode a course
 * node is hub brown, except on a legible graph (the dashboard), where it keeps
 * its course colour.
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type { GraphEdge, GraphNode } from "@/lib/data";
import type { GraphFrame } from "@/lib/graph/graphFrame";
import { MASTERY_PALETTE } from "@/lib/graph/nodeStyle";
import { KnowledgeGraph2D } from "./KnowledgeGraph2D";

afterEach(cleanup);

const NODES: GraphNode[] = [
  { id: "hub", name: "CS 111", subject: "CS", color: "#3e6f8a", mastery_tier: "unexplored", mastery_score: 0, course_id: "c1", is_subject_root: true },
  { id: "a", name: "Loops", subject: "CS", color: "#3e6f8a", mastery_tier: "mastered", mastery_score: 0.9, course_id: "c1" },
  { id: "b", name: "Recursion", subject: "CS", color: "#3e6f8a", mastery_tier: "learning", mastery_score: 0.5, course_id: "c1" },
];
const EDGES: GraphEdge[] = [
  { source: "hub", target: "a", strength: 0.7 },
  { source: "a", target: "b", strength: 0.6, relationship_type: "prerequisite" },
];
const PLACES = new Map([["hub", { x: 120, y: 140 }], ["a", { x: 260, y: 90 }], ["b", { x: 330, y: 210 }]]);
const FRAME: GraphFrame = { size: { width: 400, height: 300 }, view: { tx: 31, ty: -17, scale: 0.8 }, places: PLACES };

const world = (c: HTMLElement) => c.querySelector("svg[role=img] > g[transform]")!.getAttribute("transform");
const placeOf = (c: HTMLElement, id: string) =>
  c.querySelector(`[data-testid="graph-node"][data-node-id="${id}"]`)!.getAttribute("transform");
const fill = (c: HTMLElement, id: string) =>
  c.querySelector(`[data-testid="graph-node"][data-node-id="${id}"] [data-testid="graph-node-circle"]`)!.getAttribute("fill");

describe("KnowledgeGraph2D — openOn", () => {
  it("opens with the recorded pan, zoom and node places, at rest", () => {
    const { container } = render(<KnowledgeGraph2D nodes={NODES} edges={EDGES} width={400} height={300} legible openOn={FRAME} />);
    expect(world(container)).toBe("translate(31, -17) scale(0.8)");
    for (const [id, p] of PLACES) expect(placeOf(container, id)).toBe(`translate(${p.x}, ${p.y})`);
  });

  it("plans its own view and places without a frame, or drawn at another size", () => {
    const { container: own } = render(<KnowledgeGraph2D nodes={NODES} edges={EDGES} width={400} height={300} legible />);
    const planned = { view: world(own), a: placeOf(own, "a") };
    cleanup();
    const { container } = render(<KnowledgeGraph2D nodes={NODES} edges={EDGES} width={420} height={300} legible openOn={FRAME} />);
    expect(world(container)).not.toBe("translate(31, -17) scale(0.8)");
    expect(placeOf(container, "a")).not.toBe("translate(260, 90)");
    expect(planned.a).not.toBe("translate(260, 90)");
  });
});

describe("KnowledgeGraph2D — a course node in mastery mode", () => {
  it("is hub brown on a plain graph", () => {
    const { container } = render(<KnowledgeGraph2D nodes={NODES} edges={EDGES} width={400} height={300} colorMode="mastery" />);
    expect(fill(container, "hub")).toBe(MASTERY_PALETTE.hub);
    expect(fill(container, "a")).toBe(MASTERY_PALETTE.mastered);
  });

  it("keeps its course colour on a legible graph", () => {
    const { container } = render(
      <KnowledgeGraph2D nodes={NODES} edges={EDGES} width={400} height={300} colorMode="mastery" legible />,
    );
    expect(fill(container, "hub")).toBe("#3e6f8a");
    expect(fill(container, "a")).toBe(MASTERY_PALETTE.mastered);
  });
});
