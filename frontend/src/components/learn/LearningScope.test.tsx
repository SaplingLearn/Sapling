// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { GoalEditor, goalTargetsShown } from "./LearningScope";
import type { GraphNode } from "@/lib/data";

afterEach(cleanup);

it("requires confirmation and keeps the thirteenth target out until one is removed", () => {
  const save = vi.fn();
  const nodes = Array.from({ length: 13 }, (_, i) => ({ id: `n${i}`, name: `Concept ${i}`, course_id: "c1" } as GraphNode));
  render(<GoalEditor goal={null} nodes={nodes} busy={false} error={null} onSave={save} onCancel={vi.fn()} />);
  for (let i = 0; i < 12; i++) fireEvent.click(screen.getByRole("checkbox", { name: `Concept ${i}` }));
  expect((screen.getByRole("checkbox", { name: "Concept 12" }) as HTMLInputElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox", { name: "Concept 0" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "Concept 12" }));
  fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
  expect(save.mock.calls[0][0].target_node_ids).toHaveLength(12);
  expect(save.mock.calls[0][0].target_node_ids).not.toContain("n0");
  expect(save.mock.calls[0][0].target_node_ids).toContain("n12");
});


describe("the goal picker on a big course", () => {
  // A well-used course: 150 concepts, more than the goal can hold by far.
  const many = Array.from({ length: 150 }, (_, i) => ({ id: `n${i}`, name: `Concept ${String(i).padStart(3, "0")}`, course_id: "c1" } as GraphNode));
  const editor = () => render(<GoalEditor goal={null} nodes={many} busy={false} error={null} onSave={vi.fn()} onCancel={vi.fn()} />);

  it("puts the list in one scrolling box under a search", () => {
    editor();
    const box = screen.getByTestId("loop-goal-targets");
    expect(box.className).toContain("overflow-y-auto");
    expect(box.className).toContain("max-h-60");
    expect(screen.getByRole("searchbox", { name: "Search concepts" })).toBeTruthy();
    expect(within(box).getAllByRole("checkbox")).toHaveLength(150);
  });

  it("filters by name and never hides a checked concept behind the search", () => {
    editor();
    fireEvent.click(screen.getByTestId("loop-goal-target-n3"));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search concepts" }), { target: { value: "Concept 14" } });
    const shown = within(screen.getByTestId("loop-goal-targets")).getAllByRole("checkbox").map((c) => c.dataset.testid);
    // n3 is checked: still listed, in course order, ahead of the ten matches.
    expect(shown).toEqual(["loop-goal-target-n3", ...Array.from({ length: 10 }, (_, i) => `loop-goal-target-n${140 + i}`)]);
    expect((screen.getByTestId("loop-goal-target-n3") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("1 of 12 selected")).toBeTruthy();
  });

  it("says when nothing else matches, and keeps the checked ones", () => {
    editor();
    fireEvent.click(screen.getByTestId("loop-goal-target-n7"));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search concepts" }), { target: { value: "zzz" } });
    expect(screen.getByTestId("loop-goal-search-empty").textContent).toBe("No other concept matches that search.");
    expect(within(screen.getByTestId("loop-goal-targets")).getAllByRole("checkbox").map((c) => c.dataset.testid)).toEqual(["loop-goal-target-n7"]);
  });
});

describe("goalTargetsShown", () => {
  const nodes = [{ id: "a", name: "Arrays" }, { id: "b", name: "Binary trees" }, { id: "c", name: "Call stack" }];
  it("is every concept with no search, and the matches plus the checked ones with one, in course order", () => {
    expect(goalTargetsShown(nodes, "  ", [])).toEqual(nodes);
    expect(goalTargetsShown(nodes, "TREE", ["c"]).map((n) => n.id)).toEqual(["b", "c"]);
  });
});
