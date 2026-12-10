import { describe, expect, it } from "vitest";
import { scrollFor } from "./target";

describe("scrollFor", () => {
  const screen = [0, 800] as const;

  it("brings a target that fits to the middle of the screen", () => {
    // 100 tall at 1000: its middle (1050) to the screen's (400).
    expect(scrollFor({ top: 1000, height: 100 }, ...screen)).toBe(650);
    expect(scrollFor({ top: -300, height: 100 }, ...screen)).toBe(-650);
    // Inside a scrolling panel that starts 200 down the page.
    expect(scrollFor({ top: 1000, height: 100 }, 200, 400)).toBe(650);
  });

  it("leaves a target taller than the screen where it is when it starts in the upper half", () => {
    expect(scrollFor({ top: 150, height: 3000 }, ...screen)).toBe(0);
    expect(scrollFor({ top: 0, height: 3000 }, ...screen)).toBe(0);
  });

  it("brings a taller target's start to the top, never its middle", () => {
    // Starts below the middle: up to just under the top.
    expect(scrollFor({ top: 600, height: 3000 }, ...screen)).toBe(588);
    // Scrolled past its start: back up to it.
    expect(scrollFor({ top: -900, height: 3000 }, ...screen)).toBe(-912);
  });
});
