// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, renderHook, act, waitFor } from "@testing-library/react";
import type { GraphEdge, GraphNode } from "@/lib/data";
import type { EnrolledCourse } from "@/lib/api";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
const toast = { success: vi.fn(), error: vi.fn() };
vi.mock("../ToastProvider", () => ({ useToast: () => toast }));
vi.mock("../Icon", () => ({ Icon: () => null }));
vi.mock("@/lib/api", () => ({
  addGraphNode: vi.fn(async () => ({ already_existed: false })),
  deleteGraphNode: vi.fn(async () => ({})),
  getSessions: vi.fn(async () => ({ sessions: [] })),
}));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: vi.fn(async () => ({ attempts: [] })) }));

import { addGraphNode, getSessions } from "@/lib/api";
import { listAttempts } from "@/lib/quiz/api";
import { ConceptBox, dashboardConceptHref, useStageConcepts } from "./ConceptBox";
import type { Tier } from "../graph/concept/conceptModel";

const node = (id: string, name: string, extra: Partial<GraphNode> = {}): GraphNode => ({
  id, name, subject: "CS101", color: "#4f6bed", mastery_tier: "learning", mastery_score: 0.42, course_id: "c1", ...extra,
});
const ROOT = node("subject_root__c1", "CS101", { is_subject_root: true });
const NODES = [ROOT, node("a", "Recursion"), node("b", "Recurrences"), node("c", "Big-O")];
const COURSES = [
  { course_id: "c1", course_code: "CS101", color: "#4f6bed" },
  { course_id: "c2", course_code: "MATH210", color: "#e0614a" },
] as EnrolledCourse[];

/** The box with its state held the way the stage holds it. */
function Harness({ courseId = null, onPickCourse = vi.fn(), reload = vi.fn() }: {
  courseId?: string | null;
  onPickCourse?: (id: string) => void;
  reload?: () => void;
}) {
  const [selected, setSelected] = React.useState<GraphNode | null>(null);
  const [query, setQuery] = React.useState("");
  const [tier, setTier] = React.useState<Tier>("all");
  return (
    <ConceptBox
      userId="u1"
      nodes={NODES}
      courses={COURSES}
      selected={selected}
      onSelect={setSelected}
      query={query}
      onQuery={setQuery}
      tier={tier}
      onTier={setTier}
      courseId={courseId}
      onPickCourse={onPickCourse}
      reload={reload}
    />
  );
}

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe("ConceptBox", () => {
  it("opens on a search field and a Filters button, nothing else", () => {
    render(<Harness />);
    const box = screen.getByTestId("stage-concept-box");
    expect(within(box).getByRole("searchbox", { name: "Search concepts" })).toBeInTheDocument();
    expect(screen.getByTestId("stage-concept-filters")).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByTestId("stage-concept-results")).toBeNull();
    expect(screen.queryByRole("group", { name: "Course" })).toBeNull();
  });

  it("lists the concepts a search matches (never a course root), and picking one opens it", async () => {
    render(<Harness />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search concepts" }), { target: { value: "recur" } });
    const results = screen.getByTestId("stage-concept-results");
    expect(within(results).getAllByRole("button").map((b) => b.textContent)).toEqual(["RecursionCS101", "RecurrencesCS101"]);

    fireEvent.click(screen.getByTestId("stage-concept-result-a"));
    const detail = screen.getByTestId("stage-concept-detail");
    expect(within(detail).getByRole("heading", { name: "Recursion" })).toBeInTheDocument();
    expect(within(detail).getByText("42%")).toBeInTheDocument();
    // The panel's history and sessions load on the first concept opened.
    await waitFor(() => expect(listAttempts).toHaveBeenCalledTimes(1));
    expect(getSessions).toHaveBeenCalledWith("u1", 50);
  });

  it("says so when nothing matches", () => {
    render(<Harness />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search concepts" }), { target: { value: "zzz" } });
    expect(screen.getByText("No concepts match.")).toBeInTheDocument();
  });

  it("closes an open concept with its close button or Escape, back to the search", () => {
    render(<Harness />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search concepts" }), { target: { value: "big" } });
    fireEvent.click(screen.getByTestId("stage-concept-result-c"));
    fireEvent.click(screen.getByRole("button", { name: "Close detail panel" }));
    expect(screen.queryByTestId("stage-concept-detail")).toBeNull();

    fireEvent.click(screen.getByTestId("stage-concept-result-c"));
    fireEvent.keyDown(screen.getByTestId("stage-concept-detail"), { key: "Escape" });
    expect(screen.queryByTestId("stage-concept-detail")).toBeNull();
  });

  it("Learn this goes to the tutor; Quick quiz comes back to the dashboard on this concept", () => {
    render(<Harness />);
    fireEvent.change(screen.getByRole("searchbox", { name: "Search concepts" }), { target: { value: "recursion" } });
    fireEvent.click(screen.getByTestId("stage-concept-result-a"));
    fireEvent.click(screen.getByRole("button", { name: /Quick quiz/ }));
    const href = new URL(push.mock.calls[0][0], "http://x");
    expect(href.pathname).toBe("/quiz");
    expect(href.searchParams.get("concept")).toBe("a");
    expect(href.searchParams.get("from")).toBe("dashboard");
    expect(href.searchParams.get("return")).toBe(dashboardConceptHref("a"));
    fireEvent.click(screen.getByRole("button", { name: /Learn this/ }));
    expect(push.mock.calls[1][0]).toMatch(/^\/learn/);
  });

  it("Filters: picks a course (the graph centres on it) and a mastery tier, and counts what is on", () => {
    const onPickCourse = vi.fn();
    const { rerender } = render(<Harness onPickCourse={onPickCourse} />);
    fireEvent.click(screen.getByTestId("stage-concept-filters"));
    expect(screen.getByTestId("stage-concept-filters")).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(screen.getByTestId("stage-concept-course-c2"));
    expect(onPickCourse).toHaveBeenCalledWith("c2");

    fireEvent.click(screen.getByRole("button", { name: "Struggling" }));
    expect(screen.getByTestId("stage-concept-filter-count")).toHaveTextContent("1");
    rerender(<Harness courseId="c2" onPickCourse={onPickCourse} />);
    expect(screen.getByTestId("stage-concept-course-c2")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("stage-concept-filter-count")).toHaveTextContent("2");
  });

  it("offers Add concept only with a course picked, and adds it to that course", async () => {
    const reload = vi.fn();
    const { rerender } = render(<Harness reload={reload} />);
    fireEvent.click(screen.getByTestId("stage-concept-filters"));
    expect(screen.queryByTestId("graph-add-concept")).toBeNull();

    rerender(<Harness courseId="c1" reload={reload} />);
    fireEvent.click(screen.getByTestId("graph-add-concept"));
    fireEvent.change(screen.getByTestId("graph-add-concept-input"), { target: { value: " Memoization " } });
    fireEvent.click(screen.getByTestId("graph-add-concept-submit"));
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(addGraphNode).toHaveBeenCalledWith("u1", { concept_name: "Memoization", course_id: "c1", anchor_node_id: undefined });
    expect(toast.success).toHaveBeenCalledWith("Added “Memoization”.");
  });
});

describe("useStageConcepts", () => {
  const EDGES: GraphEdge[] = [{ source: "a", target: "b", strength: 1 }];

  it("opens ?node= once it is in the graph, once per link", () => {
    const { result, rerender } = renderHook((p: { nodes: GraphNode[]; focus: string | null }) =>
      useStageConcepts({ nodes: p.nodes, edges: EDGES, focusNodeId: p.focus }), { initialProps: { nodes: [] as GraphNode[], focus: "b" as string | null } });
    expect(result.current.selected).toBeNull();
    rerender({ nodes: NODES, focus: "b" });
    expect(result.current.selected?.id).toBe("b");
    // Closed by the student, then the graph reloads: it stays closed.
    act(() => result.current.setSelected(null));
    rerender({ nodes: [...NODES], focus: "b" });
    expect(result.current.selected).toBeNull();
  });

  it("ignores an id that is not in the graph", () => {
    const { result } = renderHook(() => useStageConcepts({ nodes: NODES, edges: EDGES, focusNodeId: "gone" }));
    expect(result.current.selected).toBeNull();
  });

  it("filters the graph by the search and the tier", () => {
    const { result } = renderHook(() => useStageConcepts({ nodes: NODES, edges: EDGES, focusNodeId: null }));
    act(() => result.current.setQuery("recur"));
    expect(result.current.graph.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(result.current.graph.edges).toEqual(EDGES);
  });
});
