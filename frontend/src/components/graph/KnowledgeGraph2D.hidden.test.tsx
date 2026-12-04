// @vitest-environment jsdom
/**
 * `hiddenIds` (legible): the nodes in it are laid out with the rest but drawn
 * at opacity 0, and so is every edge that meets one; taking a node out of the
 * set draws it where it already stands, fading in over --dur-slow.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import React from "react";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { KnowledgeGraph2D } from "./KnowledgeGraph2D";

afterEach(cleanup);

const node = (id: string, extra: Partial<GraphNode> = {}): GraphNode => ({
  id, name: id, subject: "Ling", color: "#3e6f8a", mastery_tier: "learning", mastery_score: 0.5, course_id: "c1", ...extra,
});
const NODES: GraphNode[] = [node("hub", { is_subject_root: true }), node("a"), node("b")];
const EDGES: GraphEdge[] = [
  { source: "hub", target: "a", strength: 0.6, relationship_type: "prerequisite" },
  { source: "a", target: "b", strength: 0.6, relationship_type: "prerequisite" },
];

const group = (c: HTMLElement, id: string) => c.querySelector<SVGGElement>(`[data-testid="graph-node"][data-node-id="${id}"]`)!;
const edges = (c: HTMLElement) => Array.from(c.querySelectorAll<SVGLineElement>('[data-testid="graph-edge"]'));

describe("KnowledgeGraph2D — hidden nodes", () => {
  it("lays a hidden node out but draws it, and its edges, at opacity 0", () => {
    const { container } = render(
      <KnowledgeGraph2D legible nodes={NODES} edges={EDGES} width={600} height={480} hiddenIds={new Set(["b"])} />,
    );
    expect(group(container, "b").style.opacity).toBe("0");
    expect(group(container, "a").style.opacity).not.toBe("0");
    expect(group(container, "b").style.transition).toContain("var(--dur-slow)");
    const [toA, toB] = edges(container);
    expect(toA.style.opacity).toBe("");
    expect(toB.style.opacity).toBe("0");
  });

  it("draws it where it stands once it leaves the set", () => {
    const { container, rerender } = render(
      <KnowledgeGraph2D legible nodes={NODES} edges={EDGES} width={600} height={480} hiddenIds={new Set(["b"])} />,
    );
    const at = group(container, "b").getAttribute("transform");
    rerender(<KnowledgeGraph2D legible nodes={NODES} edges={EDGES} width={600} height={480} hiddenIds={new Set()} />);
    expect(group(container, "b").style.opacity).not.toBe("0");
    expect(group(container, "b").getAttribute("transform")).toBe(at);
    expect(edges(container).every((e) => e.style.opacity === "")).toBe(true);
  });

  it("changes nothing without a set", () => {
    const { container } = render(<KnowledgeGraph2D legible nodes={NODES} edges={EDGES} width={600} height={480} />);
    expect(group(container, "b").style.transition).toBe("opacity 150ms ease");
  });
});
