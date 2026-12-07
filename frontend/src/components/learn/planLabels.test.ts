/**
 * PR #866 U3: each planned concept carries ONE label, from its kind, and a goal
 * reason only in a goal session — so no line under a concept can contradict
 * its badge (the bug: "Related practice" beside "New", on every concept).
 */
import { describe, expect, it } from "vitest";
import { planTurnText } from "./loopHistory";
import { planGoalReason, planKindLabel } from "./planLabels";

describe("planKindLabel: one label per kind, the plan board's words", () => {
  it("names each kind the planner sends", () => {
    expect(["review", "new", "started", "sibling"].map((k) => planKindLabel(k))).toEqual(["Practice again", "New", "Keep going", "Practice again"]);
  });

  it("knows nothing else, prototype names included", () => {
    expect(planKindLabel("related")).toBeNull();
    expect(planKindLabel("constructor")).toBeNull();
    expect(planKindLabel("toString")).toBeNull();
    expect(planKindLabel("")).toBeNull();
  });

  it("the transcript's plan says the same words as the plan card", () => {
    const plan = [{ node_id: "a", concept_name: "Stacks", kind: "review" }, { node_id: "b", concept_name: "Queues", kind: "sibling" }];
    expect(planTurnText(plan)).toBe("Here's today's plan. What to practise again comes first, then what's new.\n\n1. Stacks — Practice again\n2. Queues — Practice again");
  });
});

describe("planGoalReason", () => {
  it("says why a goal session plans the concept", () => {
    expect(planGoalReason("goal")).toBe("Your selected goal");
    expect(planGoalReason("prerequisite")).toBe("Prerequisite for your goal");
  });

  it("shows nothing for a reason that only repeats (or contradicts) the kind", () => {
    // what the server sent before the fix, outside a goal
    expect(planGoalReason("related")).toBeNull();
    expect(planGoalReason("review")).toBeNull();
    expect(planGoalReason(undefined)).toBeNull();
    expect(planGoalReason("toString")).toBeNull();
  });
});
