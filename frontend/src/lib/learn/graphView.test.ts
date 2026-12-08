import { describe, expect, it } from "vitest";

import type { LoopLearnerState } from "@/lib/api";
import type { GraphNode } from "@/lib/data";
import {
  conceptSkills, hasMapNodes, linkedNodeIdOf, loopConceptNames, railGraphOf, skillConceptIds, treeHrefOf,
} from "./graphView";

const node = (fields: Partial<GraphNode> & { id: string }): GraphNode => ({
  name: fields.id, course_id: "c1", mastery_tier: "unexplored", mastery_score: 0,
  is_subject_root: false, ...fields,
} as GraphNode);

describe("the concept names the panels label with", () => {
  it("names the course's own nodes and lets the plan's names win", () => {
    const names = loopConceptNames(
      [node({ id: "n1", name: "Graph name" }), node({ id: "n2", name: "Other course", course_id: "c2" })],
      "c1",
      [{ node_id: "n1", concept_name: "Plan name" }, { node_id: "n3", concept_name: "Only in the plan" }] as never,
      null,
    );
    expect(names.get("n1")).toBe("Plan name");
    expect(names.get("n3")).toBe("Only in the plan");
    expect(names.has("n2")).toBe(false);
  });

  it("takes the approved plan's names too", () => {
    const names = loopConceptNames([], "c1", null, { concepts: [{ node_id: "n9", concept_name: "Approved" }] as never });
    expect(names.get("n9")).toBe("Approved");
  });
});

describe("the course's own subgraph", () => {
  it("keeps this course's nodes and only the edges between them", () => {
    const graph = {
      nodes: [node({ id: "a" }), node({ id: "b" }), node({ id: "z", course_id: "c2" })],
      edges: [
        { source: "a", target: "b", strength: 1 },
        { source: "a", target: "z", strength: 1 },
      ],
    };
    const rail = railGraphOf(graph, "c1");
    expect(rail.nodes.map((n) => n.id)).toEqual(["a", "b"]);
    expect(rail.edges).toEqual([{ source: "a", target: "b", strength: 1 }]);
  });
});

describe("the deep link's concept", () => {
  const nodes = [node({ id: "n1", name: "Gradient Descent" })];

  it("matches ?suggest= by name, ignoring case", () => {
    expect(linkedNodeIdOf(nodes, "gradient descent", "")).toBe("n1");
  });

  it("falls back to ?topic= and is null when neither matches", () => {
    expect(linkedNodeIdOf(nodes, "", "GRADIENT DESCENT")).toBe("n1");
    expect(linkedNodeIdOf(nodes, "", "something else")).toBeNull();
    expect(linkedNodeIdOf(nodes, "", "")).toBeNull();
  });
});

describe("the skills the session panel shows", () => {
  it("lists today's plan, else the concept on screen, else nothing", () => {
    expect(skillConceptIds([{ node_id: "a" }, { node_id: "b" }], "z")).toEqual(["a", "b"]);
    expect(skillConceptIds([], "z")).toEqual(["z"]);
    expect(skillConceptIds(null, null)).toEqual([]);
  });

  it("prefers this session’s estimate over the map’s mastery", () => {
    const learner = { a: { node_id: "a", p_known: 0.8 } as LoopLearnerState };
    const nodes = [node({ id: "a", mastery_tier: "learning", mastery_score: 0.3 })];
    expect(conceptSkills(["a"], learner, nodes, new Map([["a", "Concept A"]])))
      .toEqual([{ nodeId: "a", name: "Concept A", score: 0.8 }]);
  });

  it("reads an unexplored node as not started", () => {
    const nodes = [node({ id: "a", mastery_tier: "unexplored", mastery_score: 0.9 })];
    expect(conceptSkills(["a"], {}, nodes, new Map([["a", "Concept A"]])))
      .toEqual([{ nodeId: "a", name: "Concept A", score: null }]);
  });

  it("leaves a concept with no name out — never a stand-in name", () => {
    expect(conceptSkills(["gone"], {}, [], new Map())).toEqual([]);
  });
});

describe("the knowledge map's links", () => {
  it("opens the dashboard on the concept the session is on, else plain", () => {
    expect(treeHrefOf("n 1")).toBe("/dashboard?node=n%201");
    expect(treeHrefOf(null)).toBe("/dashboard");
  });

  it("has a map once the course has a concept of its own", () => {
    expect(hasMapNodes([node({ id: "root", is_subject_root: true })])).toBe(false);
    expect(hasMapNodes([node({ id: "root", is_subject_root: true }), node({ id: "a" })])).toBe(true);
  });
});
