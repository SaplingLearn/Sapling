// @vitest-environment jsdom
/**
 * The course page's Artifacts section (owner, 2026-12-05): at most four tiles
 * wide and two rows tall. The grid caps its columns at four (a column is
 * never narrower than a quarter of the row) and the section shows two rows of
 * however many columns the grid lays out, read when the grid first mounts.
 */
import React from "react";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Artifact } from "../artifacts/model";
import { ARTIFACT_COLS, ARTIFACT_ROWS, CourseArtifacts, GRID, tilesFor } from "./CourseArtifacts";

const ARTIFACTS = Array.from({ length: 10 }, (_, i): Artifact => ({
  kind: "material", id: `m${i}`, title: `File ${i}`, category: null,
}));

/** Lays the grid out with `tracks` columns (jsdom lays nothing out). */
function layOut(tracks: number) {
  const real = window.getComputedStyle;
  vi.spyOn(window, "getComputedStyle").mockImplementation((el, pseudo) => {
    const style = real(el, pseudo);
    if ((el as HTMLElement).dataset?.testid !== "chat-course-artifact-rows") return style;
    return { ...style, gridTemplateColumns: Array.from({ length: tracks }, () => "150px").join(" ") } as CSSStyleDeclaration;
  });
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} unobserve() {} });
}

function section(artifacts: Artifact[] = ARTIFACTS, loading = false) {
  render(<CourseArtifacts artifacts={artifacts} loading={loading} onOpen={vi.fn()} onAll={vi.fn()} />);
  return screen.queryAllByTestId(/^chat-course-artifact-m/);
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("tilesFor", () => {
  it("is two rows of the grid's columns, at most four wide and never fewer than one column", () => {
    expect(ARTIFACT_COLS).toBe(4);
    expect(ARTIFACT_ROWS).toBe(2);
    expect(tilesFor(1)).toBe(2);
    expect(tilesFor(2)).toBe(4);
    expect(tilesFor(3)).toBe(6);
    expect(tilesFor(4)).toBe(8);
    // a wider grid still shows four columns' worth
    expect(tilesFor(5)).toBe(8);
    expect(tilesFor(12)).toBe(8);
    expect(tilesFor(0)).toBe(2);
  });
});

describe("the artifacts grid", () => {
  it("caps the columns at four: a column is at least a quarter of the row (less the three gaps), and never stretches past it", () => {
    expect(GRID).toContain("auto-fill");
    expect(GRID).toContain("calc((100%_-_--spacing(7.5))/4)");
    expect(GRID).toContain("gap-2.5"); // three 2.5 gaps = the 7.5 taken off the row
  });

  it("shows two rows of four before the grid is laid out (no tracks yet)", () => {
    expect(section()).toHaveLength(8);
  });

  it("shows two rows of the columns the grid lays out", () => {
    layOut(3);
    expect(section()).toHaveLength(6);
  });

  it("never more than four columns' worth", () => {
    layOut(6);
    expect(section()).toHaveLength(8);
  });

  it("reads the columns when the grid mounts after the artifacts load", () => {
    layOut(2);
    const { rerender } = render(<CourseArtifacts artifacts={[]} loading onOpen={vi.fn()} onAll={vi.fn()} />);
    expect(screen.queryByTestId("chat-course-artifact-rows")).toBeNull();
    rerender(<CourseArtifacts artifacts={ARTIFACTS} loading={false} onOpen={vi.fn()} onAll={vi.fn()} />);
    expect(screen.getAllByTestId(/^chat-course-artifact-m/)).toHaveLength(4);
  });
});
