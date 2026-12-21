import { describe, expect, it } from "vitest";
import { emptyDraft } from "../../flashcards/home/flashcardsModel";
import {
  CARDS_DEFAULTS,
  cardsSummary,
  cardsData,
  cardsStartFor,
  draftFromSettings,
  footLine,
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
    expect(normalizeCards({ concepts: [" Recursion ", "recursion", "", 4], shuffle: false, perConcept: 10, setId: "s1", name: " Mix ", examId: "" }))
      .toEqual({ concepts: ["Recursion"], custom: [], shuffle: false, perConcept: 10, setId: "s1", name: "Mix", examId: null });
    expect(normalizeCards({ concepts: [], perConcept: 7 })).toEqual(CARDS_DEFAULTS);
  });

  it("drops an 'only what's due' kept by an older version: the hub no longer offers it", () => {
    const kept = normalizeCards({ concepts: ["Recursion"], onlyDue: true });
    expect(kept).not.toHaveProperty("onlyDue");
    expect(normalizeCards({ onlyDue: true })).toEqual(CARDS_DEFAULTS);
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

  it("counts every card (waiting or not) and what Start would write", () => {
    const d = data();
    const all = summarizePick(["Variables", "Sorting"], { perConcept: 3 }, d.model);
    expect(all).toEqual({ names: ["Variables", "Sorting"], cards: 2, missing: ["Sorting"], fresh: 3 });
    expect(footLine(all)).toBe("5 cards · 3 new ones get written first");
    expect(footLine(summarizePick(["Variables"], { perConcept: 3 }, d.model))).toBe("2 cards · ready now");
  });

  it("refuses only an empty pick: a concept with no cards gets some written", () => {
    const d = data();
    expect(startProblem(summarizePick([], CARDS_DEFAULTS, d.model))).toBe("Pick at least one concept to practice.");
    expect(footLine(summarizePick([], CARDS_DEFAULTS, d.model))).toBe("Pick at least one concept to practice.");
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

  it("says why instead of leaving for nothing (a course with no concepts)", () => {
    const empty = cardsData({ nodes: [], edges: [], cards: [], courseId: "c1", now: NOW });
    expect(cardsStartFor(settings(), ctx(), empty)).toEqual({ error: "Pick at least one concept to practice." });
  });

  it("a kept 'only what's due' no longer limits Start: it reviews everything and writes what is missing", () => {
    const kept = normalizeCards({ concepts: ["Sorting"], onlyDue: true })!;
    expect(cardsStartFor(kept, ctx(), data())).toEqual({ href: "/flashcards?course=c1&concepts=Sorting&start=1" });
    expect(cardsStartFor({ ...kept, onlyDue: true } as CardsSettings, ctx(), null)).toEqual({ href: "/flashcards?course=c1&concepts=Sorting&start=1" });
  });

  it("before the hub's reads are in: a named pick still starts, the scope opens the list", () => {
    expect(cardsStartFor(settings({ concepts: ["Recursion"] }), ctx(), null))
      .toEqual({ href: "/flashcards?course=c1&concepts=Recursion&start=1" });
    expect(cardsStartFor(settings(), ctx(), null)).toEqual({ href: "/flashcards?course=c1" });
  });
});

describe("the bar's line", () => {
  it("says what the cards are on and how many (never 'due' or 'to review')", () => {
    const exam = ctx(["n1", "n2"], { id: "e1", title: "Midterm 1" });
    expect(cardsSummary(settings(), exam, data())).toBe("Midterm 1 · 3 cards");
    // An older kept "only what's due" counts every card all the same.
    expect(cardsSummary(normalizeCards({ onlyDue: true })!, exam, data())).toBe("Midterm 1 · 3 cards");
    const made = cardsSummary(settings({ concepts: ["Sorting", "Variables"], perConcept: 3, shuffle: false }), ctx(), data());
    expect(made).toBe("2 concepts · 2 cards");
    expect(made).not.toMatch(/due/i);
  });

  it("without the hub's reads, says what they are on alone", () => {
    expect(cardsSummary(settings({ name: "Mix" }), ctx(), null)).toBe("Mix");
    expect(cardsSummary(settings(), ctx(), null)).toBe("All of CS101");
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
    const bar = { shuffle: true, perConcept: 10 as const };
    expect(settingsFromDraft({ ...emptyDraft(), selected: ["Variables", "Recursion"] }, scope, d.model.columns, bar).concepts).toBeNull();
    const kept = settingsFromDraft({ ...emptyDraft(), selected: ["Graphs", "Recursion", "Variables"], custom: ["Graphs"] }, scope, d.model.columns, bar);
    expect(kept).toMatchObject({ concepts: ["Variables", "Recursion", "Graphs"], custom: ["Graphs"], perConcept: 10 });
    // A named selection is a set, even when it is the scope's concepts.
    expect(settingsFromDraft({ ...emptyDraft(), selected: scope, name: "Mine" }, scope, d.model.columns, bar).concepts).toEqual(["Variables", "Recursion"]);
  });

  it("keeps the bar's order and new cards, never a loaded set's options or 'only what's due'", () => {
    const d = data();
    const loaded = { ...emptyDraft(), selected: ["Recursion"], onlyDue: true, shuffle: false, perConcept: 3 as const, setId: "s1", name: "Set" };
    const kept = settingsFromDraft(loaded, [], d.model.columns, { shuffle: true, perConcept: 10 });
    expect(kept).toMatchObject({ shuffle: true, perConcept: 10, setId: "s1" });
    expect(kept).not.toHaveProperty("onlyDue");
    expect(draftFromSettings({ ...settings(), onlyDue: true } as CardsSettings, ["A"], null).onlyDue).toBe(false);
  });
});
