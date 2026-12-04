// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, it, expect } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PlanPills, PILL_SKIPPED } from "./PlanPills";

const PLAN = [
  { node_id: "a", concept_name: "Arrays", kind: "review" },
  { node_id: "b", concept_name: "Recursion", kind: "learn" },
  { node_id: "c", concept_name: "Linked lists", kind: "learn" },
];
afterEach(cleanup);
const pill = (id: string) => screen.getByTestId(`tutor-plan-pill-${id}`);

describe("the plan pills", () => {
  it("ticks a passed concept only when it was checked this session", () => {
    render(<PlanPills concepts={PLAN} cursor={2} currentNodeId="c" checked={["a"]} names={new Map()} />);
    expect(pill("a")).toHaveAttribute("data-state", "done");
    expect(pill("a")).toHaveTextContent("Arrays (checked)");
    expect(pill("b")).toHaveAttribute("data-state", "skipped");
    expect(pill("b")).toHaveAttribute("title", PILL_SKIPPED);
    expect(pill("b")).toHaveTextContent("Recursion (not checked)");
    expect(pill("c")).toHaveAttribute("data-state", "current");
  });

  it("ticks nothing when the plan ran out with no graded answer", () => {
    render(<PlanPills concepts={PLAN} cursor={3} currentNodeId={null} checked={[]} names={new Map()} />);
    expect(PLAN.map((c) => pill(c.node_id).getAttribute("data-state"))).toEqual(["skipped", "skipped", "skipped"]);
    expect(screen.queryByText(/\(checked\)/)).toBeNull();
  });

  it("shows a proposed plan with no state", () => {
    render(<PlanPills concepts={PLAN} cursor={-1} currentNodeId={null} checked={["a"]} names={new Map()} />);
    expect(PLAN.map((c) => pill(c.node_id).getAttribute("data-state"))).toEqual(["todo", "todo", "todo"]);
  });
});
