import { describe, expect, it } from "vitest";
import { capConcepts } from "@/lib/conceptCap";
import { keptItems, rankedItems, shownColumns } from "./ConceptMap";
import type { MapColumn, MapItem } from "./flashcardsModel";

const item = (id: string, status: MapItem["status"], custom = false): MapItem => ({ id, name: id.toUpperCase(), status, cards: 0, due: 0, custom });
const COLUMNS: MapColumn[] = [
  { label: "Unit 1", items: [item("a", "mastered"), item("b", "new"), item("c", "progress")] },
  { label: "Unit 2", items: [item("d", "mastered"), item("e", "review")] },
  { label: "Your own", items: [item("own", null, true)] },
] as MapColumn[];

describe("the flashcards map over the concept cap", () => {
  it("ranks every tile least ready first, in column order", () => {
    expect(rankedItems(COLUMNS).map((i) => i.id)).toEqual(["b", "c", "e", "own", "a", "d"]);
  });

  it("never hides a ticked tile or the student's own", () => {
    expect(keptItems(COLUMNS, ["A"])).toEqual(["a", "own"]);
  });

  it("shows each column's shown tiles, and leaves out a column with none", () => {
    const { shown } = capConcepts(rankedItems(COLUMNS), (i) => i.id, { limit: 2, keep: keptItems(COLUMNS, []) });
    const cols = shownColumns(COLUMNS, shown);
    expect(cols.map((c) => [c.col.label, c.items.map((i) => i.id)])).toEqual([["Unit 1", ["b", "c"]], ["Your own", ["own"]]]);
  });
});
