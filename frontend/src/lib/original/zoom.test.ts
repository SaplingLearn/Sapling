import { describe, expect, it } from "vitest";

import { nextZoomStep, percentOf, zoomedWidth } from "./zoom";

const LETTER = { width: 612, height: 792 };

describe("zoom", () => {
  it("steps from a fit in between to the nearest size either way", () => {
    expect(nextZoomStep(99.8, 1)).toBe(125);
    expect(nextZoomStep(110, -1)).toBe(100);
    expect(nextZoomStep(300, 1)).toBeNull();
    expect(nextZoomStep(50, -1)).toBeNull();
  });

  it("draws a page at the file's own size at 100%", () => {
    expect(zoomedWidth(100, LETTER, 500, 400)).toBe(816);
    expect(percentOf(816, LETTER)).toBeCloseTo(100);
  });

  it("fits the width, or the whole page, never wider than the column", () => {
    expect(zoomedWidth("width", LETTER, 500, 400)).toBe(500);
    expect(zoomedWidth("page", LETTER, 500, 396)).toBe(306);
    expect(zoomedWidth("page", LETTER, 500, 4000)).toBe(500);
    expect(zoomedWidth("page", LETTER, 500, 0)).toBe(500);
  });
});
