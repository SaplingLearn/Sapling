import { describe, expect, it } from "vitest";
import type { GraphEdge, GraphNode } from "@/lib/data";
import type { AttemptSummary } from "@/lib/quiz/types";
import type { QuizV2HistoryConcept, QuizV2HistoryRow } from "@/lib/quizV2/types";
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
  /** A session's record of one concept: 2 of 3 right, mastery 42% to 56%. */
  const on = (id: string, over: Partial<QuizV2HistoryConcept> = {}): QuizV2HistoryConcept =>
    ({ concept_id: id, name: id, before: 0.42, after: 0.56, answered: 3, correct: 2, ...over });
  const session = (id: string, completed: string | null, concepts: QuizV2HistoryConcept[] = [on("a")]): QuizV2HistoryRow =>
    ({ id, course_id: "c1", completed_at: completed, questions: 5, answered: 4, correct: 3, concepts });

  it("is the concept's completed quizzes, newest first, at most the row count", () => {
    const attempts = [
      attempt("q1", "a", "2026-03-01T00:00:00Z"),
      attempt("q2", "a", "2026-03-03T00:00:00Z"),
      attempt("q3", "b", "2026-03-04T00:00:00Z"),
      attempt("q4", "a", null, "in_progress"),
      ...Array.from({ length: 6 }, (_, i) => attempt(`old${i}`, "a", `2026-02-0${i + 1}T00:00:00Z`)),
    ];
    const rows = recentQuizzesFor(attempts, [], NODES[1]);
    expect(rows).toHaveLength(RECENT_QUIZ_ROWS);
    expect(rows.slice(0, 2).map((r) => r.id)).toEqual(["q2", "q1"]);
  });

  it("an attempt's row is its own score and mastery move, as before", () => {
    const scored = { ...attempt("q1", "a", "2026-03-01T00:00:00Z"), score: 6, total: 10, p_delta: 0.05 };
    const unmoved = { ...attempt("q2", "a", null), score: null, total: null, p_delta: null };
    expect(recentQuizzesFor([scored, unmoved], [], NODES[1])).toEqual([
      { id: "q1", when: "2026-03-01T00:00:00Z", at: Date.parse("2026-03-01T00:00:00Z"), score: 6, total: 10, delta: "+5%" },
      // No `completed_at`: dated by when it was made.
      { id: "q2", when: "2026-01-01T00:00:00Z", at: Date.parse("2026-01-01T00:00:00Z"), score: null, total: null, delta: "—" },
    ]);
  });

  it("is empty before the history loads, for no concept, and for a course root", () => {
    expect(recentQuizzesFor(null, null, NODES[1])).toEqual([]);
    expect(recentQuizzesFor([attempt("q1", "a", "2026-03-01T00:00:00Z")], [session("s1", "2026-03-02T00:00:00Z")], null)).toEqual([]);
    expect(recentQuizzesFor([attempt("q1", ROOT.id, "2026-03-01T00:00:00Z")], [session("s1", "2026-03-02T00:00:00Z", [on(ROOT.id)])], ROOT)).toEqual([]);
  });

  it("a quiz v2 session is a row on each concept it covered, with THAT concept's answers", () => {
    const s = session("s1", "2026-03-05T00:00:00Z", [
      on("a", { before: 0.42, after: 0.56, answered: 3, correct: 2 }),
      on("b", { before: 0.8, after: 0.74, answered: 1, correct: 0 }),
    ]);
    expect(recentQuizzesFor([], [s], NODES[1])).toEqual([
      { id: "s1", when: "2026-03-05T00:00:00Z", at: Date.parse("2026-03-05T00:00:00Z"), score: 2, total: 3, delta: "+14%" },
    ]);
    expect(recentQuizzesFor([], [s], NODES[2]).map((r) => [r.score, r.total, r.delta])).toEqual([[0, 1, "−6%"]]);
    // Not on a concept it never asked about.
    expect(recentQuizzesFor([], [s], NODES[3])).toEqual([]);
  });

  it("a session that recorded no answers or no move says so with a dash, never a number", () => {
    const rows = recentQuizzesFor([], [
      // Nothing measures mastery: the same value before and after.
      session("flat", "2026-03-05T00:00:00Z", [on("a", { before: 0, after: 0 })]),
      // Ended before per-concept answers were kept.
      session("old", "2026-03-04T00:00:00Z", [on("a", { answered: null, correct: null })]),
      // No starting value for the concept.
      session("unplanned", "2026-03-03T00:00:00Z", [on("a", { before: null, after: null })]),
      // No finish time: nothing to date it by.
      session("undated", null, [on("a")]),
    ], NODES[1]);
    expect(rows.map((r) => [r.id, r.score, r.total, r.delta])).toEqual([
      ["flat", 2, 3, "—"],
      ["old", null, null, "+14%"],
      ["unplanned", 2, 3, "—"],
    ]);
  });

  it("both quizzes' rows are one list, newest first, capped together", () => {
    const attempts = [attempt("q1", "a", "2026-03-01T00:00:00Z"), attempt("q2", "a", "2026-03-03T00:00:00Z")];
    const sessions = [session("s1", "2026-03-02T00:00:00Z"), session("s2", "2026-03-04T00:00:00Z")];
    expect(recentQuizzesFor(attempts, sessions, NODES[1]).map((r) => r.id)).toEqual(["s2", "q2", "s1", "q1"]);
    // One read failed (it settled to nothing): the other's rows still show.
    expect(recentQuizzesFor(attempts, [], NODES[1]).map((r) => r.id)).toEqual(["q2", "q1"]);
    expect(recentQuizzesFor([], sessions, NODES[1]).map((r) => r.id)).toEqual(["s2", "s1"]);
    const many = Array.from({ length: 4 }, (_, i) => session(`m${i}`, `2026-04-0${i + 1}T00:00:00Z`));
    expect(recentQuizzesFor(attempts, [...sessions, ...many], NODES[1])).toHaveLength(RECENT_QUIZ_ROWS);
  });
});

it("formats a mastery move in whole percent, and no move as a dash", () => {
  expect(formatMasteryDelta(0.123)).toBe("+12%");
  expect(formatMasteryDelta(-0.05)).toBe("−5%");
  expect(formatMasteryDelta(null)).toBe("—");
});
