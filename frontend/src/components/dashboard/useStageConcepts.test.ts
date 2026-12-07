// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { PEEK_DELAY_MS, useStageConcepts } from "./useStageConcepts";

const node = (id: string, name: string): GraphNode => ({
  id, name, subject: "CS101", color: "#4f6bed", mastery_tier: "learning", mastery_score: 0.4, course_id: "c1",
});
const NODES = [node("a", "Recursion"), node("b", "Recurrences"), node("c", "Big-O")];
const EDGES: GraphEdge[] = [{ source: "a", target: "b", strength: 1 }];

afterEach(() => vi.useRealTimers());

describe("useStageConcepts", () => {
  it("peeks a hovered node after a short rest, and drops it at once on leave", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useStageConcepts({ nodes: NODES, edges: EDGES, focusNodeId: null }));
    act(() => result.current.hover(NODES[0]));
    expect(result.current.card).toBeNull();
    act(() => vi.advanceTimersByTime(PEEK_DELAY_MS));
    expect(result.current.card).toEqual({ node: NODES[0], state: "peek" });
    act(() => result.current.hover(null));
    expect(result.current.card).toBeNull();
  });

  it("sweeping across nodes never peeks the ones passed over", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useStageConcepts({ nodes: NODES, edges: EDGES, focusNodeId: null }));
    act(() => result.current.hover(NODES[0]));
    act(() => vi.advanceTimersByTime(PEEK_DELAY_MS / 2));
    act(() => result.current.hover(NODES[1]));
    act(() => vi.advanceTimersByTime(PEEK_DELAY_MS));
    expect(result.current.card?.node.id).toBe("b");
  });

  it("an open card wins over a peek", () => {
    vi.useFakeTimers();
    const { result } = renderHook(() => useStageConcepts({ nodes: NODES, edges: EDGES, focusNodeId: null }));
    act(() => result.current.setSelected(NODES[2]));
    act(() => result.current.hover(NODES[0]));
    act(() => vi.advanceTimersByTime(PEEK_DELAY_MS));
    expect(result.current.card).toEqual({ node: NODES[2], state: "open" });
  });

  it("an open card reads the node as the graph has it now, and closes when it is gone", () => {
    const { result, rerender } = renderHook(
      (p: { nodes: GraphNode[] }) => useStageConcepts({ nodes: p.nodes, edges: EDGES, focusNodeId: null }),
      { initialProps: { nodes: NODES } },
    );
    act(() => result.current.setSelected(NODES[0]));
    const fresher = { ...NODES[0], mastery_score: 0.9, mastery_tier: "mastered" as const };
    rerender({ nodes: [fresher, NODES[1], NODES[2]] });
    expect(result.current.card).toEqual({ node: fresher, state: "open" });
    rerender({ nodes: [NODES[1], NODES[2]] });
    expect(result.current.card).toBeNull();
  });

  it("opens ?node= once it is in the graph, once per link", () => {
    const { result, rerender } = renderHook(
      (p: { nodes: GraphNode[] }) => useStageConcepts({ nodes: p.nodes, edges: EDGES, focusNodeId: "b" }),
      { initialProps: { nodes: [] as GraphNode[] } },
    );
    expect(result.current.selected).toBeNull();
    rerender({ nodes: NODES });
    expect(result.current.selected?.id).toBe("b");
    act(() => result.current.setSelected(null));
    rerender({ nodes: [...NODES] });
    expect(result.current.selected).toBeNull();
  });

  it("ignores an id that is not in the graph", () => {
    const { result } = renderHook(() => useStageConcepts({ nodes: NODES, edges: EDGES, focusNodeId: "gone" }));
    expect(result.current.selected).toBeNull();
  });

  it("keeps only what the search matches while it is typed", () => {
    const { result } = renderHook(() => useStageConcepts({ nodes: NODES, edges: EDGES, focusNodeId: null }));
    act(() => result.current.setQuery("recur"));
    expect(result.current.graph.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(result.current.graph.edges).toEqual(EDGES);
  });
});
