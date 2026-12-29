import { describe, it, expect } from "vitest";
import type { FlashcardSet } from "@/lib/flashcardSetsApi";
import type { Concept, Status } from "../../study/studyModel";
import { emptyDraft, type MapColumn, type SaveState } from "./flashcardsModel";
import {
  bringsText,
  defaultName,
  dialogActions,
  findConcepts,
  firstScope,
  freeName,
  perConceptNote,
  plannedCards,
  scopeOf,
  setForExam,
  setScopes,
  suggestedNames,
  tickedItems,
} from "./newSetModel";

const TODAY = new Date(2026, 10, 12);
const EXAMS = [
  { id: "e0", title: "Midterm 1", iso: "2026-10-01" },
  { id: "e1", title: "Midterm 2", iso: "2026-11-21" },
  { id: "e2", title: "Final", iso: "2026-12-15" },
];
const concept = (id: string, name: string, m = 0, st: Status = "progress"): Concept =>
  ({ id, name, st, m, lastStudied: null, pre: [], post: [], step: 0, group: "Basics", gap: "", weekDelta: 0 });
const CONCEPTS = [concept("n1", "Variables", 90, "mastered"), concept("n2", "Recursion", 20), concept("n3", "Sorting")];
const LINKS = { e1: ["n3", "n2", "gone"] };
const set = (over: Partial<FlashcardSet> = {}): FlashcardSet => ({
  id: "s1", name: "Midterm crunch", course_id: "c1", concepts: ["Variables"], options: { only_due: false, shuffle: true },
  exam_id: "e1", created_at: "", updated_at: "", ...over,
});

describe("what a set is for", () => {
  it("offers the exams still ahead, then the whole course", () => {
    const scopes = setScopes({ exams: EXAMS, today: TODAY, examId: null, courseLabel: "CS101" });
    expect(scopes.map(s => s.title)).toEqual(["Midterm 2", "Final", "All of CS101"]);
    expect(scopeOf(scopes, "e2")?.title).toBe("Final");
    expect(scopeOf(scopes, null)?.kind).toBe("course");
    // An exam that is gone leaves the set on the whole course.
    expect(scopeOf(scopes, "deleted")?.kind).toBe("course");
  });

  it("keeps the past exam an edited set is for", () => {
    expect(setScopes({ exams: EXAMS, today: TODAY, examId: "e0", courseLabel: "CS101" })[0].title).toBe("Midterm 1");
  });

  it("suggests the exam's concepts in the course's order, else the whole course's", () => {
    const of = (examId: string | null) => suggestedNames({ concepts: CONCEPTS, links: LINKS, examId });
    expect(of("e1")).toEqual(["Recursion", "Sorting"]);
    expect(of("e2")).toEqual(["Variables", "Recursion", "Sorting"]);
    expect(of(null)).toEqual(["Variables", "Recursion", "Sorting"]);
  });

  it("never suggests more than a set may hold, and leaves out the most ready", () => {
    const many = Array.from({ length: 103 }, (_, i) => concept(`c${i}`, `C${i}`, i < 3 ? 95 : 10, i < 3 ? "mastered" : "progress"));
    const names = suggestedNames({ concepts: many, links: {}, examId: null });
    expect(names).toHaveLength(100);
    expect(names[0]).toBe("C3");
  });

  it("a new set opens on the next exam, or on the course with none ahead", () => {
    expect(firstScope({ exams: EXAMS, links: LINKS, concepts: CONCEPTS, today: TODAY })).toEqual({ examId: "e1", names: ["Recursion", "Sorting"] });
    expect(firstScope({ exams: [EXAMS[0]], links: LINKS, concepts: CONCEPTS, today: TODAY })).toEqual({ examId: null, names: ["Variables", "Recursion", "Sorting"] });
  });
});

describe("a set's name when none is typed", () => {
  const name = (over: object, sets: FlashcardSet[] = []) =>
    defaultName({ draft: { ...emptyDraft(["A", "B"]), ...over }, sets, exams: EXAMS, courseLabel: "CS101" });

  it("is its exam, its one concept, or the course", () => {
    expect(name({ examId: "e1" })).toBe("Midterm 2");
    expect(name({ examId: "e1", selected: ["Recursion"] })).toBe("Recursion");
    expect(name({})).toBe("CS101 flashcards");
  });

  it("never repeats a name, stays within the limit, and leaves a loaded set its own", () => {
    expect(name({ examId: "e1" }, [set({ name: "midterm 2" })])).toBe("Midterm 2 (2)");
    expect(freeName("A", [set({ name: "A" }), set({ name: "A (2)" })])).toBe("A (3)");
    expect(freeName("x".repeat(80), [set({ name: "x".repeat(80) })])).toHaveLength(80);
    expect(name({ setId: "s1" }, [set()])).toBe("Midterm crunch");
  });

  it("points at the exam's set, but not at the one that is open", () => {
    expect(setForExam([set()], { examId: "e1", setId: null })?.id).toBe("s1");
    expect(setForExam([set()], { examId: "e1", setId: "s1" })).toBeNull();
    expect(setForExam([set()], { examId: null, setId: null })).toBeNull();
  });
});

describe("what a set holds", () => {
  const item = (name: string, cards = 0, due = 0) => ({ id: name, name, status: null, cards, due, custom: false });
  const columns: MapColumn[] = [{ label: "One", items: [item("Variables", 2, 1), item("Loops")] }, { label: "Two", items: [item("Trees")] }];

  it("the ticked concepts come in the map's order; finding keeps their units", () => {
    expect(tickedItems(columns, ["trees", "Variables", "Nowhere"]).map(i => i.name)).toEqual(["Variables", "Trees"]);
    expect(findConcepts(columns, " TREE ").map(c => c.label)).toEqual(["Two"]);
    expect(findConcepts(columns, "")).toBe(columns);
  });

  it("says what each concept brings, and what the set comes to", () => {
    expect(bringsText(item("A", 2, 1), { onlyDue: false, perConcept: 5 })).toBe("2 cards");
    expect(bringsText(item("A"), { onlyDue: false, perConcept: 5 })).toBe("5 new cards");
    expect(bringsText(item("A", 2, 1), { onlyDue: true, perConcept: 5 })).toBe("1 due");
    expect(bringsText(item("A", 2), { onlyDue: true, perConcept: 5 })).toBe("None due");
    expect(plannedCards({ cards: 2, missing: ["A", "B"] }, { onlyDue: false, perConcept: 5 })).toEqual({ fresh: 10, total: 12, minutes: 6 });
    expect(plannedCards({ cards: 0, missing: ["A"] }, { onlyDue: true, perConcept: 5 })).toEqual({ fresh: 0, total: 0, minutes: 0 });
    expect([perConceptNote(0, false), perConceptNote(1, false), perConceptNote(2, true)]).toEqual([
      "Every ticked concept has cards already",
      "For the 1 concept with no cards yet",
      "None are written while only due cards are reviewed",
    ]);
  });

  it("its buttons say what they do", () => {
    const save = (enabled: boolean): SaveState => ({ mode: "create", label: "Save set", enabled, canSaveAsNew: false });
    expect(dialogActions({ editing: false, save: save(true), missing: 2, onlyDue: false })).toEqual({ keep: "Save for later", go: "Make flashcards" });
    expect(dialogActions({ editing: false, save: save(true), missing: 0, onlyDue: false }).go).toBe("Save and practice");
    expect(dialogActions({ editing: true, save: save(false), missing: 2, onlyDue: false })).toEqual({ keep: "Save changes", go: "Practice" });
    expect(dialogActions({ editing: true, save: save(true), missing: 2, onlyDue: false }).go).toBe("Save and practice");
  });
});
