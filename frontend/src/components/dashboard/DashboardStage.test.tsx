// @vitest-environment jsdom
import React from "react";
import { createPortal } from "react-dom";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";

// The graph itself is d3 and SVG; here only where it puts its zoom controls matters.
vi.mock("../graph/KnowledgeGraph", () => ({
  KnowledgeGraph: (p: { zoomControlsSlot?: HTMLElement | null; zoomControlsExtra?: React.ReactNode }) =>
    p.zoomControlsSlot ? createPortal(<div data-testid="graph-zoom-controls">{p.zoomControlsExtra}</div>, p.zoomControlsSlot) : null,
}));
vi.mock("../Icon", () => ({ Icon: () => null }));

import { DashboardStage, PANELS_STORAGE_KEY } from "./DashboardStage";

const focus = {
  keyHoverCourse: null, setKeyHoverCourse: vi.fn(), graphHoverCourse: null, setGraphHoverCourse: vi.fn(),
  zoomRequest: null, zoomedCourse: null, zoomToCourse: vi.fn(),
};

function renderStage(onFullscreen = vi.fn()) {
  render(
    <DashboardStage
      hero={<h1>Good morning, Rich</h1>}
      actions={<button type="button">Start learning</button>}
      suggest={null}
      panels={<div data-testid="today-column">streak, plan, courses</div>}
      nodes={[]}
      edges={[]}
      highlightId={undefined}
      onNodeClick={vi.fn()}
      focus={focus}
      conceptCount={13}
      courseCount={4}
      onFullscreen={onFullscreen}
    />,
  );
  return onFullscreen;
}

beforeEach(() => window.localStorage.clear());
afterEach(() => cleanup());

describe("DashboardStage", () => {
  it("opens with the panels showing and the graph in its lane beside them", () => {
    renderStage();
    expect(screen.getByRole("heading", { name: "Good morning, Rich" })).toBeInTheDocument();
    expect(screen.getByText("13 concepts across 4 courses")).toBeInTheDocument();
    // The board's own tier key, under the label: how solid a node is per tier.
    expect(within(screen.getByTestId("dashboard-stage-tiers")).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Mastered", "Learning", "Struggling", "Unexplored",
    ]);
    expect(within(screen.getByTestId("dashboard-stage-panels")).getByTestId("today-column")).toBeInTheDocument();
    const toggle = screen.getByTestId("dashboard-panels-toggle");
    expect(toggle).toHaveTextContent("Hide panels");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("dashboard-stage-graph")).not.toHaveAttribute("data-centered");
  });

  it("one button hides all the panels and the graph glides to the centre; again brings them back", () => {
    renderStage();
    const toggle = screen.getByTestId("dashboard-panels-toggle");
    fireEvent.click(toggle);
    expect(screen.queryByTestId("dashboard-stage-panels")).toBeNull();
    expect(toggle).toHaveTextContent("Show panels");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    const lane = screen.getByTestId("dashboard-stage-graph");
    expect(lane).toHaveAttribute("data-centered");
    // Half the cards' column (408px): a transform, so the graph is not laid out again.
    expect(lane.className).toContain("translate-x-51");
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBe("hidden");

    fireEvent.click(toggle);
    expect(screen.getByTestId("dashboard-stage-panels")).toBeInTheDocument();
    expect(lane).not.toHaveAttribute("data-centered");
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBe("shown");
  });

  it("remembers hidden panels on this device", () => {
    window.localStorage.setItem(PANELS_STORAGE_KEY, "hidden");
    renderStage();
    expect(screen.queryByTestId("dashboard-stage-panels")).toBeNull();
    expect(screen.getByTestId("dashboard-stage-graph")).toHaveAttribute("data-centered");
  });

  it("puts the graph's zoom controls under the panels button, with fullscreen at the end", () => {
    const onFullscreen = renderStage();
    const corner = screen.getByTestId("dashboard-panels-toggle").parentElement as HTMLElement;
    const bar = within(corner).getByTestId("graph-zoom-controls");
    fireEvent.click(within(bar).getByTestId("dashboard-stage-fullscreen"));
    expect(onFullscreen).toHaveBeenCalledTimes(1);
  });
});
