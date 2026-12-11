import { describe, expect, it } from "vitest";
import { COMPACT_MAX, isCompact, uiScale } from "./uiScale";

describe("uiScale", () => {
  it("does not shrink a phone", () => {
    expect(uiScale(390, 844)).toBe(1);
    expect(uiScale(320, 568)).toBe(1);
    expect(uiScale(COMPACT_MAX, 900)).toBe(1);
  });

  it("scales a wider window as before", () => {
    expect(uiScale(1440, 900)).toBe(1);
    expect(uiScale(1024, 768)).toBeCloseTo(1024 / 1440);
    expect(uiScale(COMPACT_MAX + 1, 900)).toBe(0.7);
    expect(uiScale(3000, 2000)).toBe(1.15);
  });

  it("puts the phone layout at COMPACT_MAX and under", () => {
    expect(isCompact(COMPACT_MAX)).toBe(true);
    expect(isCompact(COMPACT_MAX + 1)).toBe(false);
  });
});
