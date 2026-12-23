import { describe, expect, it } from "vitest";
import { capConcepts, CONCEPTS_SHOWN, leastReadyFirst } from "./conceptCap";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);
const id = (x: string) => x;

describe("capConcepts", () => {
  it("shows everything under the cap, or when expanded", () => {
    expect(capConcepts(ids(5), id)).toEqual({ shown: ids(5), total: 5, hidden: 0 });
    expect(capConcepts(ids(63), id, { expanded: true }).hidden).toBe(0);
  });

  it("keeps the first CONCEPTS_SHOWN in the surface's order and says how many it hides", () => {
    const capped = capConcepts(ids(63), id);
    expect(capped.shown).toEqual(ids(CONCEPTS_SHOWN));
    expect(capped.hidden).toBe(63 - CONCEPTS_SHOWN);
  });

  it("never hides what the surface must keep (a focused or picked one), still in order", () => {
    const capped = capConcepts(ids(30), id, { limit: 3, keep: ["c20", "c1"] });
    expect(capped.shown).toEqual(["c0", "c1", "c2", "c20"]);
    expect(capped.hidden).toBe(26);
  });
});

describe("leastReadyFirst", () => {
  it("puts the ones not yet Proficient first, each group in its order", () => {
    expect(leastReadyFirst(["a", "b", "c", "d"], (x) => x === "a" || x === "c")).toEqual(["b", "d", "a", "c"]);
  });
});
