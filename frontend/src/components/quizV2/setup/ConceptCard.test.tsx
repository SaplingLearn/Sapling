import { expect, it } from "vitest";

import { tierFor } from "@/lib/graph/nodeStyle";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { flagOf, tierOf } from "./ConceptCard";

const tile = (over: Partial<QuizV2ConceptTile> = {}): QuizV2ConceptTile => ({
  concept_id: "c1",
  name: "Meiosis",
  mastery: 0.28,
  stale: false,
  need: 1,
  ...over,
});

it("bands mastery the way the map does", () => {
  expect([0.95, 0.3, 0.1, 0.09].map(tierOf)).toEqual(["mastered", "learning", "struggling", "new"]);
  // The legacy cuts (0.75 / 0.45) are not the app's any more.
  expect([0.94, 0.29].map(tierOf)).toEqual(["learning", "struggling"]);
  // One set of bands: whatever the map calls a score, the quiz calls it too.
  for (const score of [0, 0.05, 0.1, 0.2, 0.3, 0.5, 0.75, 0.9, 0.95, 1]) {
    const tier = tierFor(score);
    expect(tierOf(score)).toBe(tier === "unexplored" ? "new" : tier);
  }
});

it("picks the most urgent flag only", () => {
  expect(flagOf(tile({ misconception: true, stale: true }))?.label).toBe("Weak point");
  expect(flagOf(tile({ stale: true }))?.label).toBe("Going stale");
  expect(flagOf(tile({ mastery: 0 }))?.label).toBe("Ready to learn");
  expect(flagOf(tile())).toBeNull();
});
