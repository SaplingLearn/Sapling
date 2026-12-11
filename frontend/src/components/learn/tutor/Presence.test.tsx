// @vitest-environment jsdom
import React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { Presence, SideSlide } from "./Presence";
import { PaneSwap } from "../chat/artifacts/PaneSwap";

afterEach(cleanup);

describe("the Tutor's side columns come and go with motion", () => {
  it("SideSlide shows the sidebar, and keeps it while it slides shut, then removes it", async () => {
    const { rerender } = render(<SideSlide show><nav data-testid="side" /></SideSlide>);
    expect(screen.getByTestId("tutor-side-slide")).toContainElement(screen.getByTestId("side"));
    rerender(<SideSlide show={false}><nav data-testid="side" /></SideSlide>);
    await waitFor(() => expect(screen.queryByTestId("side")).toBeNull());
  });

  it("Presence keeps nothing when hidden from the start", () => {
    render(<Presence show={false}><div key="x" data-testid="col" /></Presence>);
    expect(screen.queryByTestId("col")).toBeNull();
  });
});

describe("PaneSwap", () => {
  it("swaps the pane's view as an artifact opens and the list comes back", () => {
    const { rerender } = render(<PaneSwap openId={null}><p>list</p></PaneSwap>);
    expect(screen.getByTestId("artifact-pane-view")).toHaveTextContent("list");
    rerender(<PaneSwap openId="cards:Trees"><p>cards</p></PaneSwap>);
    expect(screen.getByTestId("artifact-pane-view")).toHaveTextContent("cards");
    rerender(<PaneSwap openId={null}><p>list</p></PaneSwap>);
    expect(screen.getAllByTestId("artifact-pane-view")).toHaveLength(1);
  });
});
