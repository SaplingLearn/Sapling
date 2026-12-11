import { describe, expect, it } from "vitest";
import { emptyDraft } from "../../flashcards/home/flashcardsModel";
import {
  CARDS_DEFAULTS,
  cardsChips,
  cardsData,
  cardsStartFor,
  draftFromSettings,
  footLine,
  newCardsNote,
  normalizeCards,
  pickNames,
  pickTitle,
  scopeNames,
  settingsFromDraft,
  startProblem,
  summarizePick,
  type CardsSettings,
} from "./cardsModel";

const NOW = new Date("2026-11-12T12:00:00Z");
const PAST = "2026-11-11T09:00:00Z";
const FUTURE = "2026-11-20T09:00:00Z";

const node = (id: string, name: string, tier: string) => ({ id, course_id: "c1", concept_name: name, mastery_tier: tier, mastery_score: 0.5 });
const NODES = [node("n1", "Variables", "mastered"), node("n2", "Recursion", "struggling"), node("n3", "Sorting", "unexplored")];
const EDGES = [{ source: "n1", target: "n2", relationship_type: "prerequisite" }];
const card = (id: string, topic: string, due_at: string | null = null) => ({ id, topic, front: "q", back: "a", course_id: "c1", due_at });
const CARDS = [card("v1", "Variables", PAST), card("v2", "Variables", FUTURE), card("r1", "Recursion", PAST), card("d1", "CS Basics")];

const data = (cards = CARDS, custom: string[] = []) =>
  cardsData({ nodes: NODES, edges: EDGES, cards, courseId: "c1", custom, now: NOW });
const ctx = (scopeConceptIds: string[] = [], exam: { id: string; title: string } | null = null) =>
  ({ courseId: "c1", courseLabel: "CS101", exam, scopeConceptIds });
const settings = (over: Partial<CardsSettings> = {}): CardsSettings => ({ ...CARDS_DEFAULTS, ...over });

describe("normalizeCards", () => {
  it("is null for anything that is not settings", () => {
    expect(normalizeCards(null)).toBeNull();
    expect(normalizeCards("x")).toBeNull();
    expect(normalizeCards([1])).toBeNull();
  });

  it("keeps what is valid and falls back for the rest", () => {
    expect(normalizeCards({ concepts: [" Recursion ", "recursion", "", 4], onlyDue: true, shuffle: false, perConcept: 10, setId: "s1", name: " Mix ", examId: "" }))
      .toEqual({ concepts: ["Recursion"], custom: [], onlyDue: true, shuffle: false, perConcept: 10, setId: "s1", name: "Mix", examId: null });
    expect(normalizeCards({ concepts: [], perConcept: 7 })).toEqual(CARDS_DEFAULTS);
  });
});

describe("what a pick holds", () => {
  it("the hub's scope: the exam's concepts, else the course's", () => {
    const d = data();
    expect(scopeNames(ctx(["n2", "n1", "gone"]), d.concepts)).toEqual(["Recursion", "Variables"]);
    expect(scopeNames(ctx(), d.concepts).sort()).toEqual(["Recursion", "Sorting", "Variables"]);
  });

  it("drops a concept gone from the course, keeps the student's own and decks", () => {
    const d = data(CARDS, ["Graphs"]);
    const picked = pickNames(settings({ concepts: ["Old topic", "cs basics", "Recursion", "Graphs"], custom: ["Graphs"] }), ctx(), d);
    expect(picked).toEqual(["Recursion", "CS Basics", "Graphs"]);
  });

  it("counts cards, the ones waiting, and what Start would write", () => {
    const d = data();
    const all = summarizePick(["Variables", "Sorting"], { onlyDue: false, perConcept: 3 }, d.model);
    expect(all).toMatchObject({ cards: 2, waiting: 1, missing: ["Sorting"], fresh: 3, onlyDue: false });
    expect(footLine(all)).toBe("5 cards · 3 new ones get written first");
    expect(newCardsNote(all)).toBe("Made for the 1 with no cards");
    // Only what's due never generates.
    const due = summarizePick(["Variables", "Sorting"], { onlyDue: true, perConcept: 3 }, d.model);
    expect(due).toMatchObject({ cards: 1, fresh: 0, onlyDue: true });
    expect(footLine(due)).toBe("1 card · ready now");
  });

  it("with due dates untracked, Only what's due is not applied", () => {
    const d = data(CARDS.map(c => ({ ...c, due_at: null })));
    expect(summarizePick(["Variables"], { onlyDue: true, perConcept: 5 }, d.model)).toMatchObject({ onlyDue: false, cards: 2 });
  });

  it("refuses what would open on nothing", () => {
    const d = data();
    expect(startProblem(summarizePick([], CARDS_DEFAULTS, d.model))).toBe("Pick at least one concept to practice.");
    expect(startProblem(summarizePick(["Sorting"], { onlyDue: true, perConcept: 5 }, d.model))).toBe("Nothing in this selection is due right now.");
    expect(startProblem(summarizePick(["Sorting"], CARDS_DEFAULTS, d.model))).toBeNull();
  });

  it("is called by its set's name, its one concept, or its count", () => {
    expect(pickTitle({ name: " Mix " }, ["A", "B"])).toBe("Mix");
    expect(pickTitle({ name: "" }, ["A"])).toBe("A");
    expect(pickTitle({ name: "" }, ["A", "B"])).toBe("2 concepts");
  });
});

describe("Start", () => {
  it("goes to the page's starting link with the options", () => {
    const out = cardsStartFor(settings({ concepts: ["Recursion", "Sorting"], shuffle: false, perConcept: 3, name: "Mix" }), ctx(), data());
    // In the map's order: the Foundations layer (Sorting) before Recursion.
    expect(out).toEqual({ href: "/flashcards?course=c1&concepts=Sorting%7CRecursion&start=1&shuffle=0&per=3&title=Mix" });
  });

  it("the scope follows the hub's exam", () => {
    const out = cardsStartFor(settings(), ctx(["n2"]), data());
    expect(out).toEqual({ href: "/flashcards?course=c1&concepts=Recursion&start=1" });
  });

  it("says why instead of leaving for nothing", () => {
    expect(cardsStartFor(settings({ concepts: ["Sorting"], onlyDue: true }), ctx(), data())).toEqual({ error: "Nothing in this selection is due right now." });
  });

  it("before the hub's reads are in: a named pick still starts, the scope opens the list", () => {
    expect(cardsStartFor(settings({ concepts: ["Recursion"], onlyDue: true }), ctx(), null))
      .toEqual({ href: "/flashcards?course=c1&concepts=Recursion&start=1&due=1" });
    expect(cardsStartFor(settings(), ctx(), null)).toEqual({ href: "/flashcards?course=c1" });
  });
});

describe("the bar's chips", () => {
  it("say the pick, its size, the order and what gets written (never 'due')", () => {
    const chips = cardsChips(settings({ onlyDue: true }), ctx(["n1", "n2"], { id: "e1", title: "Midterm 1" }), data());
    expect(chips.map(c => c.label)).toEqual(["Midterm 1", "2 to review", "Shuffled"]);
    const made = cardsChips(settings({ concepts: ["Sorting", "Variables"], perConcept: 3, shuffle: false }), ctx(), data());
    expect(made.map(c => c.label)).toEqual(["2 concepts", "2 cards", "In order", "3 new per concept"]);
    expect(made.map(c => c.label).join(" ")).not.toMatch(/due/i);
  });

  it("without the hub's reads, say the settings alone", () => {
    expect(cardsChips(settings({ name: "Mix", onlyDue: true }), ctx(), null).map(c => c.label)).toEqual(["Mix", "Reviews only", "Shuffled"]);
    expect(cardsChips(settings(), ctx(), null).map(c => c.label)).toEqual(["All of CS101", "Shuffled", "5 new per concept"]);
  });
});

describe("the dialog's draft", () => {
  it("opens on the settings; a scope pick is for the hub's exam", () => {
    const draft = draftFromSettings(settings({ shuffle: false }), ["Recursion"], { id: "e1", title: "Midterm" });
    expect(draft).toEqual({ ...emptyDraft(), selected: ["Recursion"], shuffle: false, examId: "e1" });
    expect(draftFromSettings(settings({ concepts: ["A"], name: "Mix", setId: "s1" }), ["A"], { id: "e1", title: "M" }))
      .toMatchObject({ name: "Mix", givenName: "Mix", setId: "s1", examId: null });
  });

  it("keeps the scope as the scope, and anything else as names in the map's order", () => {
    const d = data(CARDS, ["Graphs"]);
    const scope = ["Recursion", "Variables"];
    expect(settingsFromDraft({ ...emptyDraft(), selected: ["Variables", "Recursion"] }, scope, d.model.columns).concepts).toBeNull();
    const kept = settingsFromDraft({ ...emptyDraft(), selected: ["Graphs", "Recursion", "Variables"], custom: ["Graphs"], perConcept: 10 }, scope, d.model.columns);
    expect(kept).toMatchObject({ concepts: ["Variables", "Recursion", "Graphs"], custom: ["Graphs"], perConcept: 10 });
    // A named selection is a set, even when it is the scope's concepts.
    expect(settingsFromDraft({ ...emptyDraft(), selected: scope, name: "Mine" }, scope, d.model.columns).concepts).toEqual(["Variables", "Recursion"]);
  });
});
