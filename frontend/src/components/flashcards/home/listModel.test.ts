import { describe, it, expect } from "vitest";
import type { Deck } from "./decksModel";
import type { Concept, Status } from "../../study/studyModel";
import { homeModel, type Card } from "./flashcardsModel";
import {
  dueSentence,
  dueSummary,
  dueTitle,
  localDay,
  reviewMinutes,
  reviewedFootnote,
  reviewedWeek,
  keepCards,
  setCards,
  sortCards,
  type SetCardModel,
} from "./listModel";

const NOW = new Date(2026, 10, 12, 15); // a Thursday, local time
const daysAgo = (back: number, hour = 10) => new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() - back, hour);
const card = (id: string, topic: string, extra: Partial<Card> = {}): Card =>
  ({ id, topic, front: `Q-${id}`, back: `A-${id}`, course_id: "c1", ...extra }) as Card;

describe("the due block", () => {
  it("estimates half a minute a card, rounded up, never under a minute", () => {
    expect([1, 2, 3, 10, 11].map(reviewMinutes)).toEqual([1, 1, 2, 5, 6]);
  });

  it("names the due cards' concepts once each, in the server's order", () => {
    const due = dueSummary({ dueCards: [card("a", "Recursion"), card("b", "Variables"), card("c", "recursion")] });
    expect(due).toEqual({ count: 3, minutes: 2, concepts: ["Recursion", "Variables"] });
    expect(dueTitle(due)).toBe("3 cards to review");
    expect(dueTitle(dueSummary({ dueCards: [card("a", "Recursion")] }))).toBe("1 card to review");
  });

  it("says how long and from what, or why nothing is due", () => {
    const none = dueSummary({ dueCards: [] });
    expect(dueTitle(none)).toBe("Nothing due");
    const sentence = (due = none, showDue = true, cards = 5) => dueSentence({ due, showDue, cards, from: "All of CS101" });
    expect(sentence(dueSummary({ dueCards: [card("a", "X")] }))).toBe("About 1 minute, from All of CS101.");
    expect(sentence(none, true, 0)).toBe("No cards yet. Make some from your course material to start.");
    expect(sentence(none, false)).toBe("Cards are scheduled once you rate them in a review.");
    expect(sentence()).toBe("Every card is up to date. Practice any time.");
  });
});

describe("cards reviewed", () => {
  it("is the last seven local days, oldest first, counting each card on its latest review's day", () => {
    const week = reviewedWeek([
      { last_reviewed_at: daysAgo(6).toISOString() },
      { last_reviewed_at: daysAgo(0, 0).toISOString() },
      { last_reviewed_at: daysAgo(0, 23).toISOString() },
      { last_reviewed_at: daysAgo(7, 23).toISOString() },
      { last_reviewed_at: null },
      { last_reviewed_at: "not a date" },
    ], NOW);
    expect(week.map(d => d.key)).toEqual([6, 5, 4, 3, 2, 1, 0].map(b => localDay(daysAgo(b))));
    expect(week.map(d => d.count)).toEqual([1, 0, 0, 0, 0, 0, 2]);
    expect(week[6]).toMatchObject({ label: "Thu", long: "Thursday" });
  });

  it("footnotes the week's total and how recent the last review is", () => {
    const week = (counts: number[]) => reviewedWeek([], NOW).map((d, i) => ({ ...d, count: counts[i] }));
    expect(reviewedFootnote(week([0, 0, 0, 0, 0, 0, 0]))).toBe("None reviewed this week");
    expect(reviewedFootnote(week([1, 0, 0, 0, 0, 0, 3]))).toBe("4 reviewed this week · 3 today");
    expect(reviewedFootnote(week([0, 0, 0, 0, 0, 2, 0]))).toBe("2 reviewed this week · none today");
    expect(reviewedFootnote(week([5, 0, 3, 0, 0, 0, 0]))).toBe("8 reviewed this week · none since Sunday");
  });
});

describe("your sets", () => {
  const deck = (id: string, name: string, names: string[], extra: Partial<Deck> = {}): Deck =>
    ({ id, name, names, kind: "set", tag: null, set: null, ...extra }) as unknown as Deck;
  const set = (updated_at: string) => ({ updated_at, created_at: "2026-01-01T00:00:00Z" }) as Deck["set"];
  const decks = [
    deck("auto:due", "Due today", ["Variables"], { kind: "due" }),
    deck("s1", "Old", ["Variables"], { set: set("2026-11-01T00:00:00Z") }),
    deck("auto:all", "All of CS101", ["Variables", "Recursion", "Pointers"], { kind: "all" }),
    deck("s2", "Beta", ["Recursion", "Pointers"], { set: set("2026-11-05T00:00:00Z"), tag: "Midterm 2" }),
    deck("s3", "Alpha", ["Pointers"], { set: set("2026-11-03T00:00:00Z") }),
  ];
  const cards = [
    card("v1", "Variables", { due_at: "2026-11-10T00:00:00Z" }),
    card("r1", "Recursion", { due_at: "2026-11-10T00:00:00Z" }),
    card("r2", "Recursion", { due_at: "2026-11-10T00:00:00Z" }),
    card("p1", "Pointers", { due_at: "2026-12-30T00:00:00Z" }),
  ];
  const concept = (name: string, st: Status, m: number): Concept =>
    ({ id: name, name, st, m, lastStudied: null, pre: [], post: [], step: 0, group: "Basics", gap: "", weekDelta: 0 });
  const concepts = [concept("Variables", "mastered", 90), concept("Recursion", "review", 20), concept("Pointers", "new", 0)];
  const model = (showDue: boolean) =>
    homeModel({ cards: showDue ? cards : cards.map(c => ({ ...c, due_at: null })), courseId: "c1", concepts, now: NOW.getTime() });
  const ids = (list: SetCardModel[]) => list.map(c => c.deck.id);

  it("make a card each, but for the due deck: its figures, its concepts by level, and the one to start with", () => {
    const made = setCards(decks, model(true));
    expect(ids(made)).toEqual(["s1", "auto:all", "s2", "s3"]);
    expect(made.map(c => c.concepts)).toEqual([1, 3, 2, 1]);
    expect(made.map(c => c.due)).toEqual([1, 3, 2, 0]);
    // Least ready first; a started concept is started with before a new one.
    expect(made[1].levels).toEqual([{ status: "new", count: 1 }, { status: "review", count: 1 }, { status: "mastered", count: 1 }]);
    expect(made.map(c => c.weakest?.name)).toEqual(["Variables", "Recursion", "Recursion", "Pointers"]);
    const untracked = setCards(decks, model(false));
    expect(untracked.map(c => [c.due, c.showDue])).toEqual([[0, false], [0, false], [0, false], [0, false]]);
  });

  it("a set with none of the course's concepts has no levels", () => {
    expect(setCards([deck("s9", "Mine", ["Hash tables"])], model(true))[0]).toMatchObject({ levels: [], weakest: null, minutes: 0 });
  });

  it("sort most recent first, by name or by most due; All of the course stays first", () => {
    const made = setCards(decks, model(true));
    expect(ids(sortCards(made, "recent"))).toEqual(["auto:all", "s2", "s3", "s1"]);
    expect(ids(sortCards(made, "name"))).toEqual(["auto:all", "s3", "s2", "s1"]);
    expect(ids(sortCards(made, "due"))).toEqual(["auto:all", "s2", "s1", "s3"]);
  });

  it("are found by name, exam or concept, and Due keeps the ones with cards due", () => {
    const made = setCards(decks, model(true));
    expect(ids(keepCards(made, " MIDTERM ", false))).toEqual(["s2"]);
    expect(ids(keepCards(made, "variables", false))).toEqual(["s1", "auto:all"]);
    expect(ids(keepCards(made, "", true))).toEqual(["s1", "auto:all", "s2"]);
    expect(ids(keepCards(made, "alpha", true))).toEqual([]);
  });
});
