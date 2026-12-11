// @vitest-environment jsdom
/**
 * Graph Mode's loading screen: nothing while the morph from the dashboard is
 * on its way (an opaque skeleton would flash between the two drawings);
 * otherwise the skeleton, which waits and then fades in (loading.module.css).
 */
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { clearLastGraph, rememberHandOff, type HandOff } from "@/lib/graph/lastGraph";
import GraphModeLoading from "./loading";

afterEach(() => {
  cleanup();
  clearLastGraph();
});

describe("Graph Mode's loading screen", () => {
  it("draws the skeleton, behind a wait, on a load with no morph coming", () => {
    const { container } = render(<GraphModeLoading />);
    expect(screen.getByTestId("graph-mode-skeleton")).toBeTruthy();
    expect(container.firstElementChild?.className).toMatch(/wait/);
  });

  it("draws nothing while the morph from the dashboard is on its way", () => {
    rememberHandOff({ at: performance.now(), window: { w: window.innerWidth, h: window.innerHeight } } as HandOff);
    const { container } = render(<GraphModeLoading />);
    expect(container.innerHTML).toBe("");
  });
});
