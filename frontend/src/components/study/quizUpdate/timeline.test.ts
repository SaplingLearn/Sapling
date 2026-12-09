import { describe, expect, it } from "vitest";
import { chipLabel, conceptAtMs, conceptMove, conceptStaggerMs, endAtMs, statusAt } from "./timeline";

describe("hub update timeline", () => {
  it("starts concepts at 0.9s, 250ms apart", () => {
    expect(conceptAtMs(0, 3)).toBe(900);
    expect(conceptAtMs(2, 3)).toBe(1400);
  });
  it("stays under three seconds, tightening the stagger for many concepts", () => {
    for (const n of [0, 1, 3, 5, 12, 40]) expect(endAtMs(n)).toBeLessThan(3000);
    expect(conceptStaggerMs(12)).toBeLessThan(250);
  });
  it("labels gains, losses and no change", () => {
    expect(chipLabel(conceptMove({ concept_id: "a", name: "A", before: 0.3, after: 0.44 }))).toBe("+14%");
    expect(chipLabel(conceptMove({ concept_id: "a", name: "A", before: 0.5, after: 0.44 }))).toBe("−6%");
    expect(chipLabel(conceptMove({ concept_id: "a", name: "A", before: 0.5, after: 0.5 }))).toBe("Steady");
  });
  it("sees a tier crossing only upwards", () => {
    expect(conceptMove({ concept_id: "a", name: "A", before: 0.25, after: 0.35 }).leveledUp).toBe(true);
    expect(conceptMove({ concept_id: "a", name: "A", before: 0.35, after: 0.25 }).leveledUp).toBe(false);
  });
  it("maps a score to the hub's status", () => {
    expect(statusAt(0.5)).toBe("progress");
    expect(statusAt(0.05)).toBe("new");
  });
});
