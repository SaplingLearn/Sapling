import { describe, expect, it } from "vitest";
import { recentConceptChanges } from "./recentProgress";
import type { GraphNode } from "@/lib/data";

const node = { id: "a", name: "Recursion", subject: "CS", color: "", course_id: "c1", mastery_tier: "learning", mastery_score: 0.4 } satisfies GraphNode;
const root = { ...node, id: "root", is_subject_root: true };
const now = new Date(2026, 10, 1, 12);
const change = (day: number, hour: number, node_id = "a", delta = 0.1) => ({
  node_id, created_at: new Date(2026, 10, day, hour).toISOString(), delta,
});

describe("recentConceptChanges", () => {
  it("uses local calendar bounds and shows the latest update for each concept in the chosen range", () => {
    const yesterday = change(0, 23);
    const today = change(1, 0);
    const changes = [today, yesterday, change(0, 0), change(0, 23, "root"), change(0, 23, "a", 0)];
    expect(recentConceptChanges(changes, [node, root], "yesterday", now)).toEqual([{ ...yesterday, node }]);
    expect(recentConceptChanges(changes, [node, root], "week", now)).toEqual([{ ...today, node }]);
  });

  it("includes six prior dates with today and excludes future, missing and invalid records", () => {
    const first = change(-5, 0);
    const changes = [change(-6, 23), first, change(1, 13), change(1, 1, "missing"), { ...first, created_at: "invalid" }];
    expect(recentConceptChanges(changes, [node], "week", now)).toEqual([{ ...first, node }]);
  });
});
