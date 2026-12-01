import { describe, expect, it } from "vitest";
import { intentsFor } from "./intents";

const FULL = { startWith: { id: "ht", name: "Hash Tables" }, dueCount: 7, dueHref: "/study?due=1" };

describe("New session's starts (Chat.dc.html's pills)", () => {
  it("the next exam, the weakest concept, what's due, then a question — each only when it can start", () => {
    expect(intentsFor({ ...FULL, prepare: { title: "Midterm 1" }, ask: true }).map((i) => [i.id, i.title])).toEqual([
      ["prepare", "Prepare for Midterm 1"],
      ["concept", "Learn hash tables"],
      ["review", "Review what’s due"],
      ["ask", "Just ask a question"],
    ]);
    // nothing coming up, nothing suggested, nothing due (or Study hidden), no ungraded chat: no pills
    expect(intentsFor({ ...FULL, startWith: null, dueCount: 0 })).toEqual([]);
    expect(intentsFor({ ...FULL, dueHref: null }).map((i) => i.id)).not.toContain("review");
  });

  it("a concept name reads mid-sentence; an acronym or Big-O keeps its case", () => {
    expect(intentsFor({ ...FULL, startWith: { id: "b", name: "Big-O Analysis" } })[0].title).toBe("Learn Big-O analysis");
    expect(intentsFor({ ...FULL, startWith: { id: "c", name: "CPU Scheduling" } })[0].title).toBe("Learn CPU scheduling");
  });
});
