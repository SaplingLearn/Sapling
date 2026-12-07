// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { PanelResizer } from "./PanelResizer";
import { MIN_CHAT_W, PANEL_EDGE_W, PANEL_GAP_W, PANEL_MIN_W, PANEL_W, clampPanelWidth, panelMaxWidth, readPanelWidth, savePanelWidth } from "./panelWidth";

describe("panelWidth", () => {
  beforeEach(() => window.localStorage.clear());

  it("keeps the conversation its MIN_CHAT_W and the panel within its share", () => {
    expect(panelMaxWidth(null)).toBe(Number.POSITIVE_INFINITY);
    // a wide room: the share caps it
    expect(panelMaxWidth(2000)).toBe(1300);
    // a medium room: the conversation's minimum caps it
    expect(panelMaxWidth(1100)).toBe(1100 - PANEL_GAP_W - PANEL_EDGE_W - MIN_CHAT_W);
    // a narrow room never takes it below the minimum
    expect(panelMaxWidth(700)).toBe(PANEL_MIN_W);
    expect(clampPanelWidth(100, 2000)).toBe(PANEL_MIN_W);
    expect(clampPanelWidth(5000, 2000)).toBe(1300);
    expect(clampPanelWidth(500.4, null)).toBe(500);
  });

  it("remembers a width and ignores junk", () => {
    expect(readPanelWidth()).toBeNull();
    savePanelWidth(612);
    expect(readPanelWidth()).toBe(612);
    window.localStorage.setItem("sapling.tutor.panelWidth", "abc");
    expect(readPanelWidth()).toBeNull();
    window.localStorage.setItem("sapling.tutor.panelWidth", "12");
    expect(readPanelWidth()).toBeNull();
    savePanelWidth(null);
    expect(readPanelWidth()).toBeNull();
  });
});

describe("PanelResizer", () => {
  afterEach(cleanup);
  const setup = (width = PANEL_W, max = 900) => {
    const onResize = vi.fn();
    const onReset = vi.fn();
    render(<PanelResizer width={width} max={max} onResize={onResize} onReset={onReset} controls="pane" />);
    return { handle: screen.getByTestId("tutor-panel-resize"), onResize, onReset };
  };

  it("is a focusable vertical splitter whose value is the panel's width", () => {
    const { handle } = setup(500, 900);
    expect(handle).toHaveAttribute("role", "separator");
    expect(handle).toHaveAttribute("aria-orientation", "vertical");
    expect(handle).toHaveAttribute("aria-valuenow", "500");
    expect(handle).toHaveAttribute("aria-valuemin", String(PANEL_MIN_W));
    expect(handle).toHaveAttribute("aria-valuemax", "900");
    expect(handle).toHaveAttribute("aria-controls", "pane");
    expect(handle).toHaveAttribute("tabindex", "0");
  });

  it("resizes from the keyboard: left widens, right narrows, Shift for bigger steps, Home/End, Enter resets", () => {
    const { handle, onResize, onReset } = setup(500, 900);
    fireEvent.keyDown(handle, { key: "ArrowLeft" });
    expect(onResize).toHaveBeenLastCalledWith(516, true);
    fireEvent.keyDown(handle, { key: "ArrowRight", shiftKey: true });
    expect(onResize).toHaveBeenLastCalledWith(436, true);
    fireEvent.keyDown(handle, { key: "Home" });
    expect(onResize).toHaveBeenLastCalledWith(PANEL_MIN_W, true);
    fireEvent.keyDown(handle, { key: "End" });
    expect(onResize).toHaveBeenLastCalledWith(900, true);
    fireEvent.keyDown(handle, { key: "Enter" });
    expect(onReset).toHaveBeenCalledTimes(1);
  });

  it("follows a drag and saves the width only when the drag ends", () => {
    const { handle, onResize } = setup(500, 900);
    handle.setPointerCapture = vi.fn();
    handle.hasPointerCapture = vi.fn(() => true);
    handle.releasePointerCapture = vi.fn();
    fireEvent.pointerDown(handle, { button: 0, clientX: 800, pointerId: 1 });
    expect(handle).toHaveAttribute("data-dragging", "true");
    fireEvent.pointerMove(handle, { clientX: 700, pointerId: 1 });
    expect(onResize).toHaveBeenLastCalledWith(600, false);
    fireEvent.pointerUp(handle, { clientX: 700, pointerId: 1 });
    expect(onResize).toHaveBeenLastCalledWith(600, true);
    expect(handle).toHaveAttribute("data-dragging", "false");
    expect(document.body.style.userSelect).toBe("");
  });

  it("double-click resets", () => {
    const { handle, onReset } = setup();
    fireEvent.doubleClick(handle);
    expect(onReset).toHaveBeenCalledTimes(1);
  });
});
