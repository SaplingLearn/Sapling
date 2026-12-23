// @vitest-environment jsdom
/**
 * The graph keeps its elements in three maps (nodes, links, gradients) that
 * each simulation tick writes positions through. A re-render must leave them
 * alone (#874): with inline ref callbacks React detached and re-attached every
 * element on each one, and panning, zooming and hovering all re-render.
 *
 * The maps are private to the component, so they are watched from outside:
 * every `Map` write whose value is one of the graph's elements, and every
 * delete of such an entry, is one of theirs.
 */
import React from "react";
import { cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { KnowledgeGraph2D } from "./KnowledgeGraph2D";
import { useElementRefs } from "./useElementRefs";

const node = (id: string): GraphNode => ({
  id, name: id, subject: "Ling", color: "#3e6f8a", mastery_tier: "learning", mastery_score: 0.5, course_id: "c1",
});
const NODES = ["a", "b", "c"].map(node);
const EDGES: GraphEdge[] = [
  { source: "a", target: "b", strength: 0.6, relationship_type: "prerequisite" },
  { source: "b", target: "c", strength: 0.6, relationship_type: "prerequisite" },
];

let attached: Element[] = [];
let detached: Element[] = [];
beforeEach(() => {
  attached = [];
  detached = [];
  const ours = (v: unknown): v is Element => v instanceof Element && ["g", "line", "linearGradient"].includes(v.tagName);
  const { set, delete: remove } = Map.prototype;
  vi.spyOn(Map.prototype, "set").mockImplementation(function (this: Map<unknown, unknown>, key, value) {
    if (ours(value)) attached.push(value);
    return set.call(this, key, value);
  });
  vi.spyOn(Map.prototype, "delete").mockImplementation(function (this: Map<unknown, unknown>, key) {
    const value = this.get(key);
    if (ours(value)) detached.push(value);
    return remove.call(this, key);
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

const graph = (nodes = NODES, edges = EDGES) => (
  <KnowledgeGraph2D nodes={nodes} edges={edges} width={600} height={480} colorMode="mastery" />
);
const drawn = (c: HTMLElement) => [
  ...c.querySelectorAll('[data-testid="graph-node"], [data-testid="graph-edge"], linearGradient'),
];

describe("KnowledgeGraph2D refs", () => {
  it("attaches each node, link and gradient once, and leaves them attached across re-renders", () => {
    const { container } = render(graph());
    expect(drawn(container).length).toBe(3 + 2 + 2);
    expect(new Set(attached)).toEqual(new Set(drawn(container)));
    attached = [];
    detached = [];

    // A hover, then a zoom: both re-render the whole graph.
    const a = container.querySelector('[data-node-id="a"][data-testid="graph-node"]')!;
    fireEvent.pointerEnter(a, { clientX: 10, clientY: 10 });
    fireEvent.pointerLeave(a);
    const view = () => container.querySelector("svg[role=img] > g")!.getAttribute("transform");
    const before = view();
    fireEvent.wheel(container.querySelector("svg[role=img]")!, { deltaY: -120, clientX: 50, clientY: 50 });
    expect(view()).not.toBe(before);

    expect(attached).toEqual([]);
    expect(detached).toEqual([]);
  });

  it("lets go of exactly the elements that leave", () => {
    const { container, rerender } = render(graph());
    const kept = drawn(container);
    const c = container.querySelector('[data-node-id="c"][data-testid="graph-node"]')!;
    attached = [];
    detached = [];
    rerender(graph(NODES.slice(0, 2), EDGES.slice(0, 1)));
    const gone = kept.filter((el) => !el.isConnected);
    expect(gone).toContain(c);
    expect(gone).toHaveLength(3); // the node, its link and the link's gradient
    expect(new Set(detached)).toEqual(new Set(gone));
    expect(detached).toHaveLength(3);
    expect(attached).toEqual([]);
  });
});

describe("useElementRefs", () => {
  const setup = () => {
    const els = { current: new Map<string, Element>() };
    return { els, refFor: renderHook(() => useElementRefs(els)).result.current };
  };

  it("gives one key one callback while its element is mounted, and forgets it after", () => {
    const { els, refFor } = setup();
    const ref = refFor("a");
    expect(refFor("a")).toBe(ref);
    expect(refFor("b")).not.toBe(ref);
    const el = document.createElement("i");
    const release = ref(el) as () => void;
    expect(els.current.get("a")).toBe(el);
    release();
    expect(els.current.has("a")).toBe(false);
    expect(refFor("a")).not.toBe(ref);
  });

  it("keeps a newer element that took the key before the old one let go", () => {
    const { els, refFor } = setup();
    const older = document.createElement("i");
    const newer = document.createElement("i");
    const release = refFor("a")(older) as () => void;
    refFor("a")(newer);
    release();
    expect(els.current.get("a")).toBe(newer);
  });
});
