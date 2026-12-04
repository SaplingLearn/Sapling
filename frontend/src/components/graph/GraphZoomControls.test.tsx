// @vitest-environment jsdom
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { GraphZoomControls } from "./GraphZoomControls";

afterEach(() => cleanup());

function handlers() {
  return { onZoomIn: vi.fn(), onZoomOut: vi.fn(), onReset: vi.fn() };
}

describe("GraphZoomControls", () => {
  it("is the graph's own corner stack by default", () => {
    const h = handlers();
    render(<GraphZoomControls top={12} {...h} />);
    const stack = screen.getByTestId("graph-zoom-controls");
    expect(stack).not.toHaveAttribute("data-layout");
    expect(stack).toHaveTwStyle({ top: "12px" });
    fireEvent.click(screen.getByTestId("graph-zoom-in"));
    fireEvent.click(screen.getByTestId("graph-zoom-out"));
    fireEvent.click(screen.getByTestId("graph-zoom-reset"));
    expect(h.onZoomIn).toHaveBeenCalledTimes(1);
    expect(h.onZoomOut).toHaveBeenCalledTimes(1);
    expect(h.onReset).toHaveBeenCalledTimes(1);
  });

  it("names its icon buttons in the corner stack too (not '+', '−', '⟲')", () => {
    render(<GraphZoomControls top={12} {...handlers()} />);
    const stack = screen.getByRole("group", { name: "Graph view" });
    expect(within(stack).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual([
      "Zoom in", "Zoom out", "Reset view",
    ]);
    expect(screen.getByRole("button", { name: "Reset view" })).toBe(screen.getByTestId("graph-zoom-reset"));
  });

  it("with a slot, renders as a bar inside it: out, in, reset", () => {
    const slot = document.createElement("div");
    slot.setAttribute("data-testid", "host-slot");
    document.body.appendChild(slot);
    const h = handlers();
    render(<GraphZoomControls top={12} slot={slot} {...h} />);

    const bar = within(slot).getByTestId("graph-zoom-controls");
    expect(bar).toHaveAttribute("data-layout", "bar");
    expect(within(bar).getAllByRole("button").map((b) => b.getAttribute("aria-label") ?? b.textContent)).toEqual([
      "Zoom out", "Zoom in", "Reset view",
    ]);
    fireEvent.click(within(bar).getByRole("button", { name: "Zoom in" }));
    expect(h.onZoomIn).toHaveBeenCalledTimes(1);
    slot.remove();
  });
});
