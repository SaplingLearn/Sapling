// @vitest-environment jsdom
import React from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GoalEditor } from "./LearningScope";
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

