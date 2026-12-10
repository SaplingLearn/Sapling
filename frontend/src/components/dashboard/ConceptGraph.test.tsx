// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import type { GraphEdge, GraphNode } from "@/lib/data";

// The graph is d3 and SVG; here only a drawn node per node that clicks.
type StubProps = { nodes: GraphNode[]; onNodeClick?: (n: GraphNode) => void; tooltip?: boolean; highlightId?: string };
vi.mock("../graph/KnowledgeGraph", () => ({
  KnowledgeGraph: (p: StubProps) => (
    <svg data-testid="graph-stub" data-tooltip={String(p.tooltip)} data-highlight={p.highlightId}>
      {p.nodes.map((n) => (
        <g key={n.id} data-testid="graph-node" data-node-id={n.id} onClick={() => p.onNodeClick?.(n)}>
          <circle data-testid="graph-node-circle" r={8} />
        </g>
      ))}
    </svg>
  ),
}));
vi.mock("@/lib/api", () => ({ addGraphNode: vi.fn(), deleteGraphNode: vi.fn(), getSessions: vi.fn(async () => ({ sessions: [] })) }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: vi.fn(async () => ({ attempts: [] })) }));
vi.mock("@/lib/quizV2/api", () => ({ fetchQuizV2History: vi.fn(async () => ({ sessions: [] })) }));
vi.mock("../Icon", () => ({ Icon: () => null }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("../ToastProvider", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

import { ConceptGraph } from "./ConceptGraph";

const RECURSION: GraphNode = {
  id: "a", name: "Recursion", subject: "CS101", color: "#4f6bed", mastery_tier: "learning", mastery_score: 0.4, course_id: "c1",
};

afterEach(() => cleanup());

function renderGraph(focusNodeId: string | null = null) {
  render(
    <ConceptGraph scope="dashboard-graph" nodes={[RECURSION]} edges={[]} userId="u1" reload={vi.fn()} focusNodeId={focusNodeId} />,
  );
}

describe("ConceptGraph", () => {
  it("a click on a node opens its card beside it, in this graph (the tooltip off)", () => {
    renderGraph();
    expect(screen.getByTestId("graph-stub")).toHaveAttribute("data-tooltip", "false");
    fireEvent.click(screen.getByTestId("graph-node"));
    expect(screen.getByTestId("stage-concept-card")).toHaveAttribute("data-card-state", "open");
    expect(screen.getByTestId("graph-stub")).toHaveAttribute("data-highlight", "a");
  });

  it("keeps the card's tier line as it was with graph_mode off (no Graph Mode facts)", () => {
    render(
      <ConceptGraph
        scope="dashboard-graph" nodes={[RECURSION, { ...RECURSION, id: "b", name: "Trees" }]}
        edges={[{ source: "a", target: "b", relationship_type: "prerequisite" } as GraphEdge]}
        userId="u1" reload={vi.fn()} focusNodeId="b"
      />,
    );
    expect(screen.getByTestId("stage-concept-card-status").textContent).toMatch(/^Learning · /);
    expect(screen.queryByTestId("stage-concept-card-links")).toBeNull();
  });

  it("?node= opens that concept's card", () => {
    renderGraph("a");
    expect(screen.getByTestId("stage-concept-card")).toHaveAttribute("data-card-state", "open");
  });
});
