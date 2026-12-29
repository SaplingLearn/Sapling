import { describe, expect, it } from "vitest";

import { layoutPages, pageAt, pageRead, pagesNear } from "./pageLayout";

const tall = { width: 100, height: 200 };
const wide = { width: 200, height: 100 };

describe("the column of pages", () => {
  const layout = layoutPages([tall, wide, tall], 100, 10);

  it("gives each page its own height at one width, a gap apart", () => {
    expect(layout.heights).toEqual([200, 50, 200]);
    expect(layout.tops).toEqual([0, 210, 270]);
    expect(layout.total).toBe(470);
  });

  it("knows which page a scroll position is on", () => {
    expect(pageAt(layout, 0)).toBe(1);
    expect(pageAt(layout, 215)).toBe(2);
    expect(pageAt(layout, 9999)).toBe(3);
    expect(pageRead(layout, 0)).toBe(1);
  });

  it("draws only the pages near the screen of a long file", () => {
    const long = layoutPages(Array.from({ length: 400 }, () => tall), 100, 10);
    const [first, last] = pagesNear(long, 210 * 200, 400);
    expect(first).toBeGreaterThan(190);
    expect(first).toBeLessThanOrEqual(201);
    expect(last).toBeGreaterThanOrEqual(202);
    expect(last).toBeLessThan(212);
  });
});
