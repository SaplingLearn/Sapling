// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const api = vi.hoisted(() => ({ getGraph: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), ...api }));

import type { EnrolledCourse } from "@/lib/api";
import { useLoopGraph } from "./useLoopGraph";

const COURSES = [{ course_id: "c1", course_name: "Data Structures" }] as EnrolledCourse[];
const node = (id: string) => ({
  id, concept_name: `Concept ${id}`, subject: "Data Structures", course_id: "c1",
  is_subject_root: false, mastery_tier: "learning", mastery_score: 0.4,
});
const graph = (ids: string[]) => ({
  nodes: ids.map(node),
  edges: [{ source: ids[0], target: ids[1] ?? ids[0], strength: 1 }],
  stats: {},
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("the loop screen's knowledge map", () => {
  it("reads the graph once the courses are in, and names each node", async () => {
    api.getGraph.mockResolvedValue(graph(["a", "b"]));
    const { result } = renderHook(() => useLoopGraph("u1", COURSES));
    await waitFor(() => expect(result.current.graph.nodes).toHaveLength(2));
    expect(api.getGraph).toHaveBeenCalledWith("u1");
    expect(result.current.graph.nodes.map((n) => n.name)).toEqual(["Concept a", "Concept b"]);
    expect(result.current.graph.edges).toEqual([{ source: "a", target: "b", strength: 1 }]);
    expect(result.current.loading).toBe(false);
    expect(result.current.error).toBe(false);
  });

  it("reads nothing before the courses are in", () => {
    renderHook(() => useLoopGraph("u1", null));
    expect(api.getGraph).not.toHaveBeenCalled();
  });

  it("reads nothing without a signed-in student", async () => {
    const { result } = renderHook(() => useLoopGraph("", COURSES));
    await result.current.refresh();
    expect(api.getGraph).not.toHaveBeenCalled();
  });

  it("records a failed read, and clears it on the next refresh", async () => {
    api.getGraph.mockRejectedValueOnce(new Error("nope"));
    const { result } = renderHook(() => useLoopGraph("u1", COURSES));
    await waitFor(() => expect(result.current.error).toBe(true));
    expect(result.current.graph.nodes).toEqual([]);

    api.getGraph.mockResolvedValue(graph(["a"]));
    await result.current.refresh();
    await waitFor(() => expect(result.current.error).toBe(false));
    expect(result.current.graph.nodes).toHaveLength(1);
  });

  it("lets only the latest request write: a slow earlier read is dropped", async () => {
    let settleFirst: (value: unknown) => void = () => {};
    api.getGraph
      .mockImplementationOnce(() => new Promise((resolve) => { settleFirst = resolve; }))
      .mockResolvedValueOnce(graph(["new"]));
    // courses still loading, so nothing is read until these two refreshes
    const { result } = renderHook(() => useLoopGraph("u1", null));
    const first = result.current.refresh();
    await result.current.refresh();
    await waitFor(() => expect(result.current.graph.nodes.map((n) => n.id)).toEqual(["new"]));

    settleFirst(graph(["stale"]));
    await first;
    expect(result.current.graph.nodes.map((n) => n.id)).toEqual(["new"]);
  });
});
