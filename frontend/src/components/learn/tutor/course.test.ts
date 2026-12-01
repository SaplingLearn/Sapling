import { describe, expect, it } from "vitest";
import type { GraphNode } from "@/lib/data";
import { dueDate, sessionDay, weakestStarted, whereYouAre } from "./course";

const node = (id: string, name: string, skill: number | null, root = false): GraphNode =>
  ({ id, name, is_subject_root: root, mastery_score: skill ?? 0, mastery_tier: skill == null ? "unexplored" : skill >= 0.8 ? "mastered" : skill >= 0.3 ? "learning" : "struggling", skill } as unknown as GraphNode);
const NODES = [node("tr", "Trees", null), node("st", "Stacks", 0.44), node("cs", "CS", 0.5, true), node("ar", "Arrays", 0.9), node("ht", "Hash tables", 0.22)];
const NOW = new Date(2026, 10, 26, 12);

describe("what the course page says", () => {
  it("where you are: the course's concepts, strongest first, not started last, five at most", () => {
    expect(whereYouAre(NODES).map((c) => c.name)).toEqual(["Arrays", "Stacks", "Hash tables", "Trees"]);
    expect(whereYouAre(NODES, 2).map((c) => c.id)).toEqual(["ar", "st"]);
  });

  it("the weakest is the lowest started concept; none while nothing is started", () => {
    expect(weakestStarted(NODES)?.name).toBe("Hash tables");
    expect(weakestStarted([node("tr", "Trees", null)])).toBeNull();
  });

  it("a due date reads as its day; a past one is not coming up", () => {
    expect(dueDate("2026-12-02", NOW)).toBe(new Date(2026, 11, 2).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
    expect(dueDate("2026-11-26", NOW)).not.toBeNull();
    expect(dueDate("2026-11-20", NOW)).toBeNull();
    expect(dueDate(null, NOW)).toBeNull();
  });

  it("a session reads Today, else its day", () => {
    expect(sessionDay(new Date(2026, 10, 26, 9).toISOString(), NOW)).toBe("Today");
    expect(sessionDay(new Date(2026, 10, 20, 9).toISOString(), NOW)).toBe(new Date(2026, 10, 20).toLocaleDateString(undefined, { month: "short", day: "numeric" }));
  });
});
