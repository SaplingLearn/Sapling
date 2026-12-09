import { expect, it } from "vitest";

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
  expect([0.75, 0.45, 0.1, 0.09].map(tierOf)).toEqual(["mastered", "learning", "struggling", "new"]);
});

it("picks the most urgent flag only", () => {
  expect(flagOf(tile({ misconception: true, stale: true }))?.label).toBe("Weak point");
  expect(flagOf(tile({ stale: true }))?.label).toBe("Going stale");
  expect(flagOf(tile({ mastery: 0 }))?.label).toBe("Ready to learn");
  expect(flagOf(tile())).toBeNull();
});
