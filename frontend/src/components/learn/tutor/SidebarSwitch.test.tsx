// @vitest-environment jsdom
// The Tutor sidebar and a plan's sidebar trade places with motion; reduced motion swaps them at once.
// The two are one width, so nothing animates a width (owner, 2026-12-06).
import React from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const fx = vi.hoisted(() => ({ reduced: false }));
vi.mock("framer-motion", async (importOriginal) => {
  const actual = await importOriginal<typeof import("framer-motion")>();
  return { ...actual, useReducedMotion: () => fx.reduced };
});

import { SidebarSwitch, type SidebarPane } from "./SidebarSwitch";

afterEach(() => {
  cleanup();
  fx.reduced = false;
});

const side = (pane: SidebarPane) => (
  <SidebarSwitch pane={pane}>
    {pane === "plan" ? <aside data-testid="plan" /> : <nav data-testid="tutor" />}
  </SidebarSwitch>
);

describe("SidebarSwitch", () => {
  it("shows the first sidebar in place", () => {
    render(side("tutor"));
    expect(screen.getByTestId("tutor-side-switch")).toContainElement(screen.getByTestId("tutor"));
    expect(screen.getByTestId("tutor-side-switch").getAttribute("data-pane")).toBe("tutor");
  });

  it("the outgoing sidebar fades out while the incoming one comes in; the column's width is never written", async () => {
    const { rerender } = render(side("tutor"));
    rerender(side("plan"));
    const column = screen.getByTestId("tutor-side-switch");
    expect(column.getAttribute("data-pane")).toBe("plan");
    // both are there while the Tutor sidebar fades; then it is gone
    expect(screen.getByTestId("tutor")).toBeTruthy();
    expect(screen.getByTestId("plan")).toBeTruthy();
    await waitFor(() => expect(screen.queryByTestId("tutor")).toBeNull());
    expect(column.style.width).toBe("");
    rerender(side("tutor"));
    await waitFor(() => expect(screen.queryByTestId("plan")).toBeNull());
    expect(screen.getByTestId("tutor")).toBeTruthy();
  });

  it("reduced motion: the sidebars swap at once", () => {
    fx.reduced = true;
    const { rerender } = render(side("tutor"));
    rerender(side("plan"));
    expect(screen.queryByTestId("tutor")).toBeNull();
    expect(screen.getByTestId("plan")).toBeTruthy();
  });
});
