import { describe, expect, it } from "vitest";
import { blobPath, hashId, seeded } from "./shape";

describe("a concept's blob (M17)", () => {
  it("hashes an id the way the prototype does", () => {
    expect(hashId("")).toBe(0);
    expect(hashId("a")).toBe(97);
    expect(hashId("ab")).toBe(97 * 31 + 98);
    expect(hashId("k17")).toBe(hashId("k17"));
  });

  it("draws the same outline for the same concept, every time", () => {
    expect(blobPath("concept-1", 12)).toBe(blobPath("concept-1", 12));
    expect(blobPath("concept-1", 12)).not.toBe(blobPath("concept-2", 12));
  });

  it("is a closed 16-point outline", () => {
    const d = blobPath("concept-3", 20);
    expect(d.startsWith("M")).toBe(true);
    expect(d.endsWith("Z")).toBe(true);
    expect(d.match(/Q/g)).toHaveLength(16);
  });

  it("stays within its wobble of the radius", () => {
    const r = 20;
    const nums = blobPath("concept-4", r).match(/-?\d+(\.\d+)?/g)!.map(Number);
    for (let i = 0; i + 1 < nums.length; i += 2) {
      const dist = Math.hypot(nums[i], nums[i + 1]);
      expect(dist).toBeGreaterThan(r * 0.8);
      expect(dist).toBeLessThan(r * 1.2);
    }
  });

  it("seeds a repeatable sequence in 0..1", () => {
    const a = seeded(42);
    const b = seeded(42);
    for (let i = 0; i < 5; i++) {
      const x = a();
      expect(x).toBe(b());
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
    }
  });
});
