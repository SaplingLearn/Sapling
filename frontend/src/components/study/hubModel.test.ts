import { describe, it, expect } from "vitest";
import type { Assignment } from "@/lib/api";
import type { AttemptSummary } from "@/lib/quiz/types";
import type { QuizV2HistoryRow } from "@/lib/quizV2/types";
import type { GuideCard } from "@/lib/studyGuide/types";
import {
  assessmentsForCourse,
  cardCounts,
  cardsFor,
  cardsOfCourse,
  chipsThatFit,
  conceptMarks,
  courseLabel,
  draftsOf,
  ALL_TAB, examTabs,
  focusCardsLabel,
  newDraft,
  planDates,
  prerequisitesOf,
  planIsEmpty,
  quickReviewEstimate,
  saveOutcome,
  recentActivity,
  roadmapColumns,
  tileActionsHint,
  tileCardsLabel,
  readinessMeta,
  upcomingOf,
  RECENT_MAX,
  type Draft,
  type RoadmapMarks,
} from "./hubModel";
import type { Assessment, Concept, Status } from "./studyModel";

const TODAY = new Date(2026, 10, 8, 12);
const iso = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;

const concept = (id: string, st: Status = "progress", extra: Partial<Concept> = {}): Concept => ({
  id, name: id.toUpperCase(), st, m: st === "mastered" ? 95 : 50, lastStudied: null,
  pre: [], post: [], step: 0, group: "Foundations", gap: "", weekDelta: 0, ...extra,
});
const assignment = (id: string, title: string, day: number | null, type: string, course = "c1"): Assignment => ({
  id, user_id: "u1", title, due_date: day == null ? null : `${iso(day)}T00:00:00Z`, assignment_type: type, course_id: course,
});
const assessment = (id: string, type: Assessment["type"], day: number, title = id): Assessment =>
  ({ id, type, rawType: type.toLowerCase(), title, iso: iso(day) });

describe("courseLabel", () => {
  it("is the code, else the name, else nothing", () => {
    expect(courseLabel({ course_code: "CS101", course_name: "Intro" })).toBe("CS101");
    expect(courseLabel({ course_code: "", course_name: "Intro" })).toBe("Intro");
    expect(courseLabel(null)).toBe("");
  });
});

describe("a course's dated work", () => {
  const rows = [
    assignment("late", "Final", 20, "final"),
    assignment("hw", "Lab 5", 10, "homework"),
    assignment("undated", "Someday", null, "exam"),
    assignment("elsewhere", "Other Final", 12, "exam", "c2"),
    assignment("q", "Pop quiz", 7, "other"),
  ];

  it("keeps this course's dated rows, soonest first, classified", () => {
    const list = assessmentsForCourse(rows, "c1");
    expect(list.map(e => [e.id, e.type, e.iso])).toEqual([
      ["q", "Quiz", iso(7)], // "other", so the title decides
      ["hw", "Homework", iso(10)],
      ["late", "Exam", iso(20)],
    ]);
    expect(list[2].rawType).toBe("final"); // the stored type rides along
  });

  it("upcoming counts today", () => {
    const list = [assessment("past", "Exam", 7), assessment("today", "Quiz", 8), assessment("week", "Homework", 15), assessment("far", "Exam", 16)];
    expect(upcomingOf(list, TODAY).map(e => e.id)).toEqual(["today", "week", "far"]);
  });
});

describe("examTabs", () => {
  const list = [assessment("old", "Exam", 1), assessment("hw", "Homework", 9), assessment("next", "Quiz", 12), assessment("later", "Exam", 20)];

  it("gives every exam and quiz a tab, past or not, and never homework", () => {
    expect(examTabs(list, null).exams.map(e => e.id)).toEqual(["old", "next", "later"]);
  });

  it("defaults to All concepts (no exam)", () => {
    expect(examTabs(list, null).exam).toBeNull();
    expect(examTabs(list, ALL_TAB).exam).toBeNull();
    expect(examTabs([], null).exam).toBeNull();
  });

  it("follows the selection while it is still a tab, else All concepts", () => {
    expect(examTabs(list, "later").exam?.id).toBe("later");
    expect(examTabs(list, "gone").exam).toBeNull();
    expect(examTabs(list, "hw").exam).toBeNull(); // homework is not a tab
  });
});

describe("flashcards per concept", () => {
  it("counts by name, ignoring case and outer spaces", () => {
    const counts = cardCounts([
      { id: "1", topic: "Loops" }, { id: "2", topic: " loops " }, { id: "3", topic: "Arrays" },
      { id: "4", topic: null }, { id: "5" },
    ]);
    expect(cardsFor(counts, "LOOPS")).toBe(2);
    expect(cardsFor(counts, "Arrays")).toBe(1);
    expect(cardsFor(counts, "Recursion")).toBe(0);
    expect(cardsFor(counts, "")).toBe(0);
  });

  it("a card made for another course does not count here; one with no course goes by its topic", () => {
    const cards = [
      { id: "here", topic: "Loops", course_id: "c1" },
      { id: "there", topic: "Loops", course_id: "c2" }, // a same-named concept in another course
      { id: "old", topic: "Loops", course_id: null },
      { id: "older", topic: "Loops" },
    ];
    expect(cardsOfCourse(cards, "c1").map(c => c.id)).toEqual(["here", "old", "older"]);
    expect(cardsFor(cardCounts(cardsOfCourse(cards, "c1")), "Loops")).toBe(3);
    expect(cardsFor(cardCounts(cardsOfCourse(cards, "c3")), "Loops")).toBe(2);
  });

  it("words the action by how many there are", () => {
    expect(focusCardsLabel(0)).toBe("Make flashcards");
    expect(focusCardsLabel(1)).toBe("Review 1 flashcard");
    expect(focusCardsLabel(3)).toBe("Review 3 flashcards");
    expect(tileCardsLabel(0)).toBe("Make Flashcards");
    expect(tileCardsLabel(2)).toBe("2 Flashcards");
  });

  it("the tile's tooltip names only what its menu offers", () => {
    expect(tileActionsHint(true)).toBe("Quiz or flashcards for this concept");
    expect(tileActionsHint(false)).toBe("Flashcards for this concept");
  });
});

describe("chipsThatFit", () => {
  it("is zero with nothing to show, and never collapses one of two otherwise", () => {
    expect(chipsThatFit([])).toBe(0);
    expect(chipsThatFit(["A prerequisite whose name alone is far wider than the line"])).toBe(1);
    // Both are shown however wide they are: "+1 more" says less than the name.
    expect(chipsThatFit(["A prerequisite whose name alone is far wider than the line", "B"])).toBe(2);
    // The third is what "+N more" is for.
    expect(chipsThatFit(["A prerequisite whose name alone is far wider than the line", "B", "C"])).toBe(2);
  });

  it("fits short names, and stops while there is still room for '+N more'", () => {
    expect(chipsThatFit(["Loops", "Arrays"])).toBe(2);
    // Each is 28 + 10 * 6.4 + 5 = 97 wide; two fit the 230 line only when
    // nothing has to follow them.
    expect(chipsThatFit(["Recursion!", "Iteration!"])).toBe(2);
    // Width alone would fit only one here, but two are shown regardless and
    // the third becomes "+1 more".
    expect(chipsThatFit(["Recursion!", "Iteration!", "Induction!"])).toBe(2);
  });
});

describe("conceptMarks", () => {
  const a = concept("a"), b = concept("b", "review", { pre: ["a", "ghost"] });
  const byId = new Map([a, b].map(t => [t.id, t]));

  it("Up Next follows the clicked concept, else the head of the queue", () => {
    expect(conceptMarks(byId, b, null, null)).toMatchObject({ sel: null, rec: b, focus: b, hot: null });
    expect(conceptMarks(byId, b, "a", null)).toMatchObject({ sel: a, rec: b, focus: a, hot: a });
  });

  it("the highlight follows the hovered concept, never the focus", () => {
    const marks = conceptMarks(byId, b, "a", "b");
    expect(marks.hot).toBe(b);
    expect(marks.focus).toBe(a);
  });

  it("an id that is not on the course is no one", () => {
    expect(conceptMarks(byId, null, "gone", "gone")).toEqual({ sel: null, rec: null, focus: null, hot: null });
  });

  it("prerequisites resolve in order and drop unknown ids", () => {
    expect(prerequisitesOf(b, byId)).toEqual([a]);
    expect(prerequisitesOf(null, byId)).toEqual([]);
  });
});

describe("roadmapColumns", () => {
  const none: RoadmapMarks = { sel: null, rec: null, hot: null, lvl: null };
  // a -> b -> c, plus d on its own; all in one column unless a group says otherwise.
  const a = concept("a", "mastered", { post: ["b"] });
  const b = concept("b", "progress", { pre: ["a"], post: ["c"], step: 1 });
  const c = concept("c", "review", { pre: ["b"], step: 2 });
  const d = concept("d", "new");
  const topics = [a, b, c, d];
  const tiles = (marks: RoadmapMarks) =>
    Object.fromEntries(roadmapColumns(topics, marks, "c1", {})[0].shown.map(x => [x.t.id, x]));

  it("makes a column per group, keyed on the course, with its mastered count and bars", () => {
    const cols = roadmapColumns([a, concept("z", "new", { group: "Advanced", step: 3 })], none, "c1", {});
    expect(cols.map(col => [col.label, col.key, col.frac])).toEqual([["Foundations", "c1Foundations", "1/1"], ["Advanced", "c1Advanced", "0/1"]]);
    expect(cols[0].bars).toEqual(["var(--state-mastery)"]);
  });

  it("marks the clicked concept and Up Next", () => {
    const t = tiles({ ...none, sel: b, rec: c, hot: b });
    expect(t.b).toMatchObject({ isSel: true, isNext: false });
    expect(t.c).toMatchObject({ isSel: false, isNext: true });
  });

  it("labels what the hot concept needs and what it unlocks, and dims the rest", () => {
    const t = tiles({ ...none, hot: b });
    expect(t.a.rel).toBe("Needed First");
    expect(t.c.rel).toBe("Unlocks");
    expect(t.b.rel).toBe("");
    expect([t.a.dim, t.b.dim, t.c.dim, t.d.dim]).toEqual([false, false, false, true]);
  });

  it("dims nothing for a hot concept with no links", () => {
    const t = tiles({ ...none, hot: d });
    expect(Object.values(t).some(x => x.dim || x.rel)).toBe(false);
  });

  it("the legend filter dims every other status", () => {
    const t = tiles({ ...none, lvl: "review" });
    expect([t.a.dim, t.b.dim, t.c.dim, t.d.dim]).toEqual([true, true, false, true]);
  });

  describe("with the selected exam's concepts", () => {
    // Two columns: Foundations (a, d) and Core Methods (b, c).
    const b2 = { ...b, group: "Core Methods" }, c2 = { ...c, group: "Core Methods" };
    const all = [a, b2, c2, d];
    const shape = (marks: RoadmapMarks) =>
      roadmapColumns(all, marks, "c1", {}).map(col => [col.label, col.shown.map(x => x.t.id), col.frac, col.bars.length]);

    it("shows the whole course without them", () => {
      const whole = [["Foundations", ["a", "d"], "1/2", 2], ["Core Methods", ["b", "c"], "0/2", 2]];
      expect(shape(none)).toEqual(whole);
      expect(shape({ ...none, covered: null })).toEqual(whole);
    });

    it("shows only those concepts, and counts each column over what it shows", () => {
      expect(shape({ ...none, covered: new Set(["a", "c"]) }))
        .toEqual([["Foundations", ["a"], "1/1", 1], ["Core Methods", ["c"], "0/1", 1]]);
    });

    it("leaves out a column with none of them, and keeps the key of one that stays", () => {
      const cols = roadmapColumns(all, { ...none, covered: new Set(["b", "c"]) }, "c1", {});
      expect(cols.map(col => col.key)).toEqual(["c1Core Methods"]);
      expect(cols[0].frac).toBe("0/2");
    });

    it("keeps the course's column order whichever concepts are shown", () => {
      // Over the whole course Early (depths 0 and 1) comes before Late (depths
      // 0 and 3). Over the exam's two alone Late (0) would sort ahead of
      // Early (1); a tab change must not reshuffle the columns.
      const list = [
        concept("e0", "new", { group: "Early", step: 0 }), concept("e1", "new", { group: "Early", step: 1 }),
        concept("l0", "new", { group: "Late", step: 0 }), concept("l3", "new", { group: "Late", step: 3 }),
      ];
      const labels = (marks: RoadmapMarks) => roadmapColumns(list, marks, "c1", {}).map(col => col.label);
      expect(labels(none)).toEqual(["Early", "Late"]);
      expect(labels({ ...none, covered: new Set(["e1", "l0"]) })).toEqual(["Early", "Late"]);
    });

    it("still marks and dims the tiles it shows", () => {
      const cols = roadmapColumns(all, { ...none, covered: new Set(["a", "c"]), rec: c2, lvl: "review" }, "c1", {});
      expect(cols[0].shown[0]).toMatchObject({ dim: true, isNext: false });
      expect(cols[1].shown[0]).toMatchObject({ dim: false, isNext: true });
    });
  });

  describe("a long column", () => {
    const mastered = ["m1", "m2", "m3", "m4", "m5"].map(id => concept(id, "mastered"));
    const open = { c1Foundations: true };
    const column = (list: Concept[], marks = none, openCols = {}) => roadmapColumns(list, marks, "c1", openCols)[0];

    it("is left alone at four tiles or fewer", () => {
      const col = column(mastered.slice(0, 4));
      expect(col.shown).toHaveLength(4);
      expect(col.hidden).toEqual([]);
    });

    it("keeps unmastered tiles first, topping up to four with mastered ones", () => {
      const col = column([...mastered, concept("u1", "review"), concept("u2", "new")]);
      // Both unmastered stay; mastered ones top the column up to four.
      expect(col.shown.map(x => x.t.id)).toEqual(["m1", "m2", "u1", "u2"]);
      expect(col.hidden.map(x => x.t.id)).toEqual(["m3", "m4", "m5"]);
    });

    it("shows four of a column of more than four unmastered, folding the rest", () => {
      const unmastered = ["u1", "u2", "u3", "u4", "u5", "u6"].map(id => concept(id, "new"));
      const col = column([mastered[0], ...unmastered]);
      expect(col.shown.map(x => x.t.id)).toEqual(["u1", "u2", "u3", "u4"]);
      expect(col.hidden.map(x => x.t.id)).toEqual(["m1", "u5", "u6"]);
    });

    it("keeps every pinned tile even past four", () => {
      const sel = concept("u6", "new", { pre: ["u1", "u2", "u3"], post: ["u4"] });
      const list = [...["u1", "u2", "u3", "u4", "u5"].map(id => concept(id, "new")), sel, concept("u7", "new")];
      const col = column(list, { ...none, sel, rec: list[4] });
      // The selection, its four links and Up Next: six pinned, all kept; u7 folds.
      expect(col.shown.map(x => x.t.id)).toEqual(["u1", "u2", "u3", "u4", "u5", "u6"]);
      expect(col.hidden.map(x => x.t.id)).toEqual(["u7"]);
    });

    it("keeps the column's order among the kept tiles", () => {
      const list = [concept("u1", "new"), mastered[0], concept("u2", "review"), mastered[1], concept("u3", "progress"), mastered[2]];
      const col = column(list, { ...none, rec: mastered[1] });
      // Up Next (m2) is pinned, then u1..u3; they stay where the column had them.
      expect(col.shown.map(x => x.t.id)).toEqual(["u1", "u2", "m2", "u3"]);
      expect(col.hidden.map(x => x.t.id)).toEqual(["m1", "m3"]);
    });

    it("never folds away the selected concept, Up Next, or the selection's links", () => {
      const m5 = concept("m5", "mastered", { pre: ["m4"] });
      const list = [...mastered.slice(0, 4), m5];
      expect(column(list).hidden.map(x => x.t.id)).toEqual(["m5"]);
      const col = column(list, { ...none, sel: m5 });
      expect(col.shown.map(x => x.t.id)).toEqual(["m1", "m2", "m4", "m5"]); // m5 and its prerequisite m4
      expect(col.hidden.map(x => x.t.id)).toEqual(["m3"]);
    });

    it("open shows everything and still says what closing would hide", () => {
      const col = column(mastered, none, open);
      expect(col.open).toBe(true);
      expect(col.shown).toHaveLength(5);
      expect(col.hidden.map(x => x.t.id)).toEqual(["m5"]);
    });
  });
});

describe("quickReviewEstimate", () => {
  it("is two minutes a concept, and always worded as a guess", () => {
    expect(quickReviewEstimate(1)).toBe("~ 2 min");
    expect(quickReviewEstimate(5)).toBe("~ 10 min");
  });
});

describe("recentActivity", () => {
  const at = (day: number, hour: number) => new Date(2026, 10, day, hour).toISOString();
  const attempt = (id: string, over: Partial<AttemptSummary> = {}): AttemptSummary => ({
    quiz_id: id, status: "completed", concept_node_id: "rec", concept_name: "Recursion", course_id: "c1",
    score: 6, total: 10, difficulty: "medium", mastery_before: 0.25, mastery_after: 0.3, p_delta: 0.05,
    created_at: at(7, 10), completed_at: at(7, 11), ...over,
  });
  const guide = (id: string, over: Partial<GuideCard> = {}): GuideCard => ({
    id, title: "Exam 2 guide", course_id: "c1", course_name: "Intro to CS", course_code: "CS101", semester: null,
    scope_kind: "exam", scope_label: "Exam 2", goal: "exam_prep", depth: "standard", status: "ready",
    generated_at: at(6, 9), created_at: at(5, 9), saved_at: null, new_materials: 0, bars: [],
    counts: { sections: 0, blocks: 0, practice: 0, minutes: 0 }, ...over,
  });
  const course = { course_id: "c1", course_code: "CS101", course_name: "Intro to CS" };
  const topics = [concept("rec", "review", { name: "Recursion" }), concept("loop", "progress", { name: "Loops" })];
  const rows = (input: Partial<Parameters<typeof recentActivity>[0]>) =>
    recentActivity({ attempts: [], sessions: [], cards: [], guides: [], topics, course, today: TODAY, ...input });
  const session = (id: string, over: Partial<QuizV2HistoryRow> = {}): QuizV2HistoryRow => ({
    id, course_id: "c1", completed_at: at(8, 9), questions: 5, answered: 4, correct: 3,
    concepts: [
      { concept_id: "rec", name: "Recursion", before: 0.25, after: 0.39, answered: 3, correct: 2 },
      { concept_id: "loop", name: "Loops", before: 0.6, after: 0.6, answered: 1, correct: 1 },
    ],
    ...over,
  });

  it("a finished quiz is a row with its score and the concept's mastery change", () => {
    expect(rows({ attempts: [attempt("a1")] })).toEqual([{
      key: "qa1", at: Date.parse(at(7, 11)), kind: "quiz", title: "Recursion Quiz", meta: "Quiz · Yesterday",
      result: "60%", resultColor: "var(--warn)", chips: [{ id: "rec", name: "Recursion", delta: 5 }],
    }]);
  });

  it("leaves out unfinished or unscored attempts, and other courses' quizzes", () => {
    const out = rows({ attempts: [
      attempt("open", { status: "in_progress" as AttemptSummary["status"] }),
      attempt("unscored", { score: null }),
      attempt("empty", { total: 0 }),
      attempt("elsewhere", { course_id: "c2", concept_node_id: "other" }),
      attempt("by-concept", { course_id: null, p_delta: null }), // no course on the row, but one of its concepts
    ] });
    expect(out.map(r => r.key)).toEqual(["qby-concept"]);
    expect(out[0].chips).toEqual([]);
  });

  it("groups flashcard reviews by deck and day, for this course's decks only", () => {
    const out = rows({ cards: [
      { id: "1", topic: "Loops", last_reviewed_at: at(8, 9) },
      { id: "2", topic: "loops ", last_reviewed_at: at(8, 10) }, // a deck of its own spelling, same course
      { id: "3", topic: "Loops", last_reviewed_at: at(8, 11) },
      { id: "4", topic: "Loops", last_reviewed_at: at(5, 9) },
      { id: "5", topic: "CS101", last_reviewed_at: at(4, 9) }, // a deck named for the course
      { id: "6", topic: "Chemistry", last_reviewed_at: at(8, 9) },
      { id: "7", topic: "Loops", last_reviewed_at: null },
    ] });
    expect(out.map(r => [r.title, r.result, r.meta])).toEqual([
      ["Loops", "2 cards", "Flashcards · Today"],
      ["loops ", "1 card", "Flashcards · Today"],
      ["Loops", "1 card", "Flashcards · Nov 5"],
      ["CS101", "1 card", "Flashcards · Nov 4"],
    ]);
    expect(out[0].at).toBe(Date.parse(at(8, 11))); // the deck's latest review
  });

  it("a review of a card made for another course is not this course's activity", () => {
    const out = rows({ cards: [
      { id: "1", topic: "Loops", course_id: "c2", last_reviewed_at: at(8, 9) },
      { id: "2", topic: "Loops", course_id: "c1", last_reviewed_at: at(8, 10) },
      { id: "3", topic: "Loops", last_reviewed_at: at(8, 11) },
    ] });
    expect(out.map(r => [r.title, r.result])).toEqual([["Loops", "2 cards"]]);
  });

  it("an unreadable review date drops the row instead of breaking the list", () => {
    const out = rows({ cards: [
      { id: "1", topic: "Loops", last_reviewed_at: "not a date" },
      { id: "2", topic: "Recursion", last_reviewed_at: at(8, 9) },
    ] });
    expect(out.map(r => r.title)).toEqual(["Recursion"]);
  });

  it("lists this course's study guides, each linked to its reader", () => {
    const out = rows({ guides: [guide("g1"), guide("g2", { course_id: "c2" }), guide("g3", { title: "Loops review" })] });
    expect(out.map(r => [r.key, r.title, r.meta, r.result, r.href])).toEqual([
      ["gg1", "Exam 2 guide", "Study Guide · Nov 6", "", "/study/guide/g1"],
      ["gg3", "Loops review", "Study Guide · Nov 6", "", "/study/guide/g3"],
    ]);
  });

  it("a guide still being written is dated by when it was made", () => {
    const out = rows({ guides: [guide("g1", { status: "generating", generated_at: null })] });
    expect(out.map(r => [r.at, r.meta])).toEqual([[Date.parse(at(5, 9)), "Study Guide · Nov 5"]]);
  });

  it("is newest first across kinds, capped at RECENT_MAX", () => {
    const mixed = rows({
      attempts: [attempt("a1")],
      cards: [{ id: "1", topic: "Loops", last_reviewed_at: at(8, 9) }],
      guides: [guide("g1")],
    });
    expect(mixed.map(r => r.kind)).toEqual(["cards", "quiz", "guide"]);
    const many = Array.from({ length: RECENT_MAX + 5 }, (_, i) => attempt(`a${i}`, { completed_at: at(1, 1 + (i % 20)) }));
    expect(rows({ attempts: many })).toHaveLength(RECENT_MAX);
  });

  it("a finished quiz v2 session is a row that opens its summary, with its score and what it moved", () => {
    expect(rows({ sessions: [session("qs_1")] })).toEqual([{
      key: "vqs_1", at: Date.parse(at(8, 9)), kind: "quiz", title: "Recursion · Loops", meta: "Quiz · Today",
      result: "75%", resultColor: "var(--warn)",
      // Loops did not move: no chip, never "+0".
      chips: [{ id: "rec", name: "Recursion", delta: 14 }],
      href: "/quiz/session/qs_1",
    }]);
  });

  it("a session that kept no score or change shows its date and nothing made up", () => {
    const flat = (id: string) => ({ concept_id: id, name: "Recursion", before: 0, after: 0, answered: null, correct: null });
    const [old, bare] = rows({ sessions: [
      // Ended before counts were kept, with nothing measuring mastery.
      session("old", { questions: null, answered: null, correct: null, concepts: [flat("rec")] }),
      // Ended with no snapshot at all.
      session("bare", { completed_at: at(7, 9), questions: null, answered: null, correct: null, concepts: [] }),
    ] });
    expect([old.title, old.meta, old.result, old.chips, old.href]).toEqual(["Recursion", "Quiz · Today", "", [], "/quiz/session/old"]);
    expect([bare.title, bare.meta, bare.result, bare.chips]).toEqual(["Your quiz", "Quiz · Yesterday", "", []]);
  });

  it("leaves out other courses' sessions and one with no finish time", () => {
    const out = rows({ sessions: [
      session("elsewhere", { course_id: "c2", concepts: [] }),
      session("undated", { completed_at: null }),
      // No course on the row, but on one of this course's concepts.
      session("by-concept", { course_id: null }),
    ] });
    expect(out.map(r => r.key)).toEqual(["vby-concept"]);
  });

  it("both quizzes' rows are one list, newest first", () => {
    const out = rows({
      attempts: [attempt("a1", { completed_at: at(7, 11) }), attempt("a2", { completed_at: at(8, 11) })],
      sessions: [session("s1", { completed_at: at(8, 9) }), session("s2", { completed_at: at(6, 9) })],
    });
    expect(out.map(r => r.key)).toEqual(["qa2", "vs1", "qa1", "vs2"]);
    // An old attempt has nowhere to open; a session opens its summary.
    expect(out.map(r => r.href)).toEqual([undefined, "/quiz/session/s1", undefined, "/quiz/session/s2"]);
  });

  it("with no course there is nothing to show", () => {
    expect(recentActivity({ attempts: [attempt("a1")], sessions: [session("s1", { course_id: null })], cards: [], guides: [guide("g1")], topics: [], course: null, today: TODAY })).toEqual([]);
  });
});

describe("the Exams and Deadlines editor", () => {
  const saved = [assessment("hw", "Homework", 10, "Lab 5"), { ...assessment("e2", "Exam", 18, "Exam 2"), rawType: "midterm" }];
  const opened = new Map(saved.map(e => [e.id, e]));
  const fresh = (over: Partial<Draft> = {}): Draft => ({ ...newDraft(TODAY, 2, 1), ...over });

  it("a blank row is an exam a week out, with an id of its own", () => {
    expect(newDraft(TODAY, 3, 42)).toEqual({ id: "new-42-3", type: "Exam", title: "", iso: iso(15), isNew: true });
    expect(newDraft(new Date(2026, 11, 28), 0, 1).iso).toBe("2027-01-04"); // across the year
  });

  it("opens on the saved rows as they are", () => {
    expect(draftsOf(saved)).toEqual([
      { id: "hw", type: "Homework", title: "Lab 5", iso: iso(10) },
      { id: "e2", type: "Exam", title: "Exam 2", iso: iso(18) },
    ]);
  });

  it("an untouched editor writes nothing", () => {
    expect(planDates(draftsOf(saved), opened)).toEqual({ remove: [], update: [], add: [], addedExam: null });
  });

  it("patches only what changed, and leaves the stored type alone unless the class changed", () => {
    const [hw, e2] = draftsOf(saved);
    const plan = planDates([{ ...hw, type: "Quiz" }, { ...e2, title: " Exam Two ", iso: iso(19) }], opened);
    expect(plan.update).toEqual([
      { id: "hw", patch: { assignment_type: "quiz" } },
      { id: "e2", patch: { title: "Exam Two", due_date: iso(19) } }, // still a "midterm"
    ]);
    expect(plan.remove).toEqual([]);
  });

  it("removes the saved rows the editor no longer has", () => {
    expect(planDates(draftsOf(saved).slice(1), opened).remove).toEqual(["hw"]);
  });

  it("never removes or patches a row it was not opened with", () => {
    // The list loaded after the editor opened: the editor saw nothing.
    const plan = planDates([fresh({ title: "Final" })], new Map());
    expect(plan.remove).toEqual([]);
    expect(plan.update).toEqual([]);
    expect(plan.add).toEqual([{ title: "Final", due_date: iso(15), assignment_type: "exam" }]);
    // A saved-looking row that was not in the opened set is left alone too.
    expect(planDates(draftsOf(saved), new Map()).update).toEqual([]);
  });

  it("names a blank row for its type and position", () => {
    const plan = planDates([...draftsOf(saved), fresh({ type: "Quiz", title: "  " })], opened);
    expect(plan.add).toEqual([{ title: "Quiz 3", due_date: iso(15), assignment_type: "quiz" }]);
  });

  it("a blank row's default name steps past names the editor already has", () => {
    // Two saved "Exam 1"/"Exam 3"-style names would collide with the defaults
    // for rows 1 and 3; the calendar would refuse them as duplicates.
    const plan = planDates([
      { id: "e1", type: "Exam", title: "exam 2", iso: iso(18) },
      fresh({ id: "n1" }), // row 2: "Exam 2" is taken (case aside), so "Exam 3"
      fresh({ id: "n2" }), // row 3: "Exam 3" just went, so "Exam 4"
      fresh({ id: "n3", type: "Quiz" }), // row 4: nothing is called "Quiz 4"
    ], new Map());
    expect(plan.add.map(a => a.title)).toEqual(["Exam 3", "Exam 4", "Quiz 4"]);
  });

  it("the tab to open afterwards is the last exam or quiz added, never homework", () => {
    const rows = [fresh({ id: "n1", title: "Midterm" }), fresh({ id: "n2", title: "Final", iso: iso(30) }), fresh({ id: "n3", type: "Homework", title: "Lab" })];
    expect(planDates(rows, new Map()).addedExam).toEqual({ title: "Final", iso: iso(30) });
    expect(planDates([rows[2]], new Map()).addedExam).toBeNull();
  });
});

describe("saveOutcome", () => {
  const plan = (add: number, other = 0) => ({
    remove: Array.from({ length: other }, (_, i) => `r${i}`),
    update: [],
    add: Array.from({ length: add }, (_, i) => ({ title: `Exam ${i + 1}`, due_date: iso(15), assignment_type: "exam" })),
    addedExam: null,
  });

  it("is 'Dates saved' when every new row went in, or there were none to send", () => {
    expect(saveOutcome(plan(2), { saved_count: 2 })).toEqual({ saved: true, message: "Dates saved" });
    expect(saveOutcome(plan(0, 1), null)).toEqual({ saved: true, message: "Dates saved" });
    // An older server that does not count: taken at its word.
    expect(saveOutcome(plan(1), {})).toEqual({ saved: true, message: "Dates saved" });
  });

  it("names what the calendar skipped, and why", () => {
    const out = saveOutcome(plan(2), {
      saved_count: 0, skipped_count: 2,
      skipped: [
        { title: "Exam 1", due_date: iso(15), reason: "duplicate" },
        { title: "Exam 2", due_date: null, reason: "no_enrollment" },
      ],
    });
    expect(out).toEqual({
      saved: false,
      message: 'Not saved: "Exam 1" (already on your calendar), "Exam 2" (not a course you are enrolled in).',
    });
  });

  it("says the rest went in when it did", () => {
    const some = saveOutcome(plan(2), { saved_count: 1, skipped: [{ title: "Exam 1", reason: "duplicate" }] });
    expect(some).toEqual({ saved: false, message: 'Not saved: "Exam 1" (already on your calendar). Your other changes were saved.' });
    expect(saveOutcome(plan(1, 1), { saved_count: 0, skipped: [{ title: "Exam 1", reason: "duplicate" }] }).message)
      .toBe('Not saved: "Exam 1" (already on your calendar). Your other changes were saved.');
  });

  it("without the skipped list it still does not claim a save", () => {
    expect(saveOutcome(plan(1), { saved_count: 0 })).toEqual({ saved: false, message: "1 of 1 new date was not saved." });
    expect(saveOutcome(plan(3), { saved_count: 1 }).message).toBe("2 of 3 new dates were not saved. Your other changes were saved.");
    expect(saveOutcome(plan(1), { saved_count: 0, skipped: [{ title: "Exam 1", reason: "something new" }] }).message)
      .toBe('Not saved: "Exam 1" (not accepted).');
  });

  it("an untouched editor is an empty plan", () => {
    expect(planIsEmpty(plan(0))).toBe(true);
    expect(planIsEmpty(plan(1))).toBe(false);
    expect(planIsEmpty(plan(0, 1))).toBe(false);
  });
});

describe("the line under the readiness label", () => {
  const exam = { iso: "2026-11-18" };
  it("is the concept count for the whole course", () => {
    expect(readinessMeta(null, 4, false, TODAY)).toBe("4 concepts");
    expect(readinessMeta(null, 1, false, TODAY)).toBe("1 concept");
    expect(readinessMeta(null, 0, false, TODAY)).toBeNull();
  });

  it("is the exam's date, with the count only when the figure is the exam's own", () => {
    expect(readinessMeta(exam, 2, true, TODAY)).toBe("Wed, Nov 18 · 2 concepts");
    // Nothing linked (or not read yet): the figure is wider than the exam.
    expect(readinessMeta(exam, 4, false, TODAY)).toBe("Wed, Nov 18");
    expect(readinessMeta(exam, 0, true, TODAY)).toBe("Wed, Nov 18");
  });
});
