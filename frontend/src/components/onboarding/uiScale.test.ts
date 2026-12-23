import { describe, expect, it } from "vitest";
import { COMPACT_WIDTH, isCompact, uiScale } from "./uiScale";

describe("uiScale", () => {
  it("does not shrink a phone", () => {
    expect(uiScale(390, 844)).toBe(1);
    expect(uiScale(320, 568)).toBe(1);
    expect(uiScale(COMPACT_WIDTH - 1, 900)).toBe(1);
  });

  it("scales a wider window as before", () => {
    expect(uiScale(1440, 900)).toBe(1);
    expect(uiScale(1024, 768)).toBeCloseTo(1024 / 1440);
    expect(uiScale(COMPACT_WIDTH, 900)).toBe(0.7);
    expect(uiScale(3000, 2000)).toBe(1.15);
  });

  it("puts the phone layout under COMPACT_WIDTH, as Tailwind's max-[720px] does", () => {
    expect(isCompact(COMPACT_WIDTH - 1)).toBe(true);
    expect(isCompact(COMPACT_WIDTH)).toBe(false);
  });
});
