import { describe, expect, it } from "vitest";
import { MIDTERM_CONCEPTS, midtermPlan, planNodes } from "@/lib/plans/__fixtures__/plans";
import { planLookup } from "./lookup";

describe("a plan card's concepts (board 10)", () => {
  it("are named off the course graph; one the course no longer has is left out, never a stand-in name", () => {
    const plan = midtermPlan();
    const gone = plan.concept_ids[0];
    const lookup = planLookup([], planNodes(MIDTERM_CONCEPTS.filter((c) => c.id !== gone)));
    const levels = lookup.levelsOf(plan);
    expect(levels.map((c) => c.id)).toEqual(plan.concept_ids.filter((id) => id !== gone));
    expect(levels.map((c) => c.name)).not.toContain("Concept");
    // the count is of the concepts shown
    expect(lookup.readyOf(plan)).toBe(levels.filter((c) => c.level === "profic").length);
  });
});
