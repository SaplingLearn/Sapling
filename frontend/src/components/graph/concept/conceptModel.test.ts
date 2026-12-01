import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode } from "@/lib/data";
import type { AttemptSummary } from "@/lib/quiz/types";
import { filterGraph, formatMasteryDelta, recentQuizzesFor, RECENT_QUIZ_ROWS } from "./conceptModel";

const node = (id: string, name: string, tier: GraphNode["mastery_tier"], extra: Partial<GraphNode> = {}): GraphNode => ({
  id, name, subject: "CS101", color: "#4f6bed", mastery_tier: tier, mastery_score: 0.5, course_id: "c1", ...extra,
});
const ROOT = node("subject_root__c1", "CS101", "unexplored", { is_subject_root: true });
const NODES = [ROOT, node("a", "Recursion", "mastered"), node("b", "Big-O", "struggling"), node("c", "Recurrences", "learning")];
const EDGES: GraphEdge[] = [
  { source: "subject_root__c1", target: "a", strength: 1 },
  { source: "a", target: "c", strength: 1 },
  { source: "b", target: "c", strength: 1 },
];

describe("filterGraph", () => {
  it("leaves the graph as it is with no search", () => {
    const g = filterGraph(NODES, EDGES, "  ");
    expect(g.nodes).toBe(NODES);
    expect(g.edges).toBe(EDGES);
  });

  it("matches a search on the concept's name or its course, ignoring case and spaces round it", () => {
    expect(filterGraph(NODES, EDGES, "  RECUR ").nodes.map((n) => n.id)).toEqual(["a", "c"]);
    expect(filterGraph(NODES, EDGES, "cs101").nodes).toHaveLength(4);
  });

  it("keeps only the links whose ends both stay", () => {
    expect(filterGraph(NODES, EDGES, "recur").edges).toEqual([EDGES[1]]);
  });
});

describe("recentQuizzesFor", () => {
  const attempt = (id: string, concept: string, completed: string | null, status = "completed") =>
    ({ quiz_id: id, concept_node_id: concept, status, completed_at: completed, created_at: "2026-01-01T00:00:00Z" }) as AttemptSummary;

  it("is the concept's completed quizzes, newest first, at most the row count", () => {
    const attempts = [
      attempt("q1", "a", "2026-03-01T00:00:00Z"),
      attempt("q2", "a", "2026-03-03T00:00:00Z"),
      attempt("q3", "b", "2026-03-04T00:00:00Z"),
      attempt("q4", "a", null, "in_progress"),
      ...Array.from({ length: 6 }, (_, i) => attempt(`old${i}`, "a", `2026-02-0${i + 1}T00:00:00Z`)),
    ];
    const rows = recentQuizzesFor(attempts, NODES[1]);
    expect(rows).toHaveLength(RECENT_QUIZ_ROWS);
    expect(rows.slice(0, 2).map((r) => r.quiz_id)).toEqual(["q2", "q1"]);
  });

  it("is empty before the history loads, for no concept, and for a course root", () => {
    expect(recentQuizzesFor(null, NODES[1])).toEqual([]);
    expect(recentQuizzesFor([attempt("q1", "a", "2026-03-01T00:00:00Z")], null)).toEqual([]);
    expect(recentQuizzesFor([attempt("q1", ROOT.id, "2026-03-01T00:00:00Z")], ROOT)).toEqual([]);
  });
});

it("formats a mastery move in whole percent, and no move as a dash", () => {
  expect(formatMasteryDelta(0.123)).toBe("+12%");
  expect(formatMasteryDelta(-0.05)).toBe("−5%");
  expect(formatMasteryDelta(null)).toBe("—");
});
