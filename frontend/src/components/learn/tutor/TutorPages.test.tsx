/**
 * #866 K21: a meter's tier is the map's own (the backend's cuts), and on the
 * skill ladder (the loop's graph) the ladder's cuts.
 */
import { describe, expect, it } from "vitest";

import { MASTERY_PALETTE, tierFor } from "@/lib/graph/nodeStyle";
import { masteryTone, meterTier } from "./TutorPages";

describe("#866 K21 — a skill meter colours mastery as the map does", () => {
  it.each([
    [0.97, "mastered"], [0.95, "mastered"], [0.88, "learning"], [0.8, "learning"], [0.44, "learning"],
    [0.3, "learning"], [0.29, "struggling"], [0.1, "struggling"], [0.05, "unexplored"], [null, "unexplored"],
  ] as const)("score %s is the map's %s tier, in the map key's colour", (score, tier) => {
    expect(meterTier(score)).toBe(tier);
    expect(masteryTone(score)).toBe(MASTERY_PALETTE[tier]);
    expect(meterTier(score)).toBe(score == null ? "unexplored" : tierFor(score));
  });
});

describe("Tutor redesign phase 2 — the skill ladder (the loop's graph)", () => {
  it("uses the ladder's cuts: 85% is the top tier, 79% is not; no score is unexplored", () => {
    expect(meterTier(0.85, true)).toBe("mastered");
    expect(meterTier(0.79, true)).toBe("learning");
    expect(meterTier(null, true)).toBe("unexplored");
  });
});
