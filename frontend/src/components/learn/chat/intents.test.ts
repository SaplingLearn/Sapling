import { describe, expect, it } from "vitest";
import { intentsFor } from "./intents";

const FULL = { startWith: { id: "ht", name: "Hash Tables" } };

describe("the Tutor home's starts (the pills under the box)", () => {
  it("the next exam, then the weakest concept — each only when it can start; nothing due, no Just ask", () => {
    expect(intentsFor({ ...FULL, prepare: { title: "Midterm 1" } }).map((i) => [i.id, i.title])).toEqual([
      ["prepare", "Prepare for Midterm 1"],
      ["concept", "Learn hash tables"],
    ]);
    // nothing coming up, nothing suggested: no pills
    expect(intentsFor({ startWith: null })).toEqual([]);
  });

  it("a concept name reads mid-sentence; an acronym or Big-O keeps its case", () => {
    expect(intentsFor({ startWith: { id: "b", name: "Big-O Analysis" } })[0].title).toBe("Learn Big-O analysis");
    expect(intentsFor({ startWith: { id: "c", name: "CPU Scheduling" } })[0].title).toBe("Learn CPU scheduling");
  });
});
