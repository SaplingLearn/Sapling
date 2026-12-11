import type React from "react";
import { describe, expect, it, vi } from "vitest";
import type { AttemptSummary, PlannedConcept } from "@/lib/quiz/types";
import { readEntry } from "@/lib/quizV2/entry";
import type { QuizV2HistoryRow } from "@/lib/quizV2/types";
import type { StudyNext } from "@/lib/studyApi";
import type { GuideCard } from "@/lib/studyGuide/types";
import { CONCEPTS_PARAM, decodeConcepts } from "@/lib/toolHrefs";
import { cardCounts, quickReviewEstimate } from "../hubModel";
import type { Concept, ExamScope, Status } from "../studyModel";
import {
  cardsTile,
  conceptsInScope,
  guideTile,
  lastQuiz,
  pickGuide,
  quizTile,
  tileLinks,
  type TileLinks,
} from "./tilesModel";
import { QuizFigures } from "./tileParts";

const TODAY = new Date(2026, 10, 8, 12);
const day = (d: number, hour = 12) => new Date(2026, 10, d, hour).toISOString();

const concept = (id: string, st: Status = "progress"): Concept => ({
  id, name: id.toUpperCase(), st, m: 50, lastStudied: null, pre: [], post: [], step: 0, group: "Core", gap: "", weekDelta: 0,
});
const TOPICS = [concept("a"), concept("b"), concept("c")];
const SCOPE: ExamScope = { id: "e1", title: "Midterm 1", ids: new Set(["c", "a"]) };

/** Links that say what they were asked for, so a test reads the request off the href. */
const LINKS: TileLinks = {
  quizStart: ids => `quiz-start:${ids ? ids.join(",") : "course"}`,
  quizHome: "quiz-home",
  cardsStart: names => `cards-start:${names.join(",")}`,
  cardsPick: names => `cards-pick:${names.join(",")}`,
  cardsHome: "cards-home",
  guideOpen: id => `guide:${id}`,
  guideNew: examId => `guide-new:${examId ?? "course"}`,
  guideHome: "guide-home",
};

const attempt = (id: string, conceptId: string, at: string, over: Partial<AttemptSummary> = {}): AttemptSummary => ({
  quiz_id: id, status: "completed", concept_node_id: conceptId, concept_name: conceptId.toUpperCase(), course_id: null,
  score: 1, total: 2, difficulty: "medium", mastery_before: 0.4, mastery_after: 0.46, p_delta: 0.06,
  created_at: at, completed_at: at, ...over,
});
const session = (id: string, at: string | null, concepts: [string, number | null, number | null][], over: Partial<QuizV2HistoryRow> = {}): QuizV2HistoryRow => ({
  id, title: null, course_id: "c1", completed_at: at, questions: 4, answered: 4, correct: 3,
  concepts: concepts.map(([cid, before, after]) => ({ concept_id: cid, name: cid.toUpperCase(), before, after, answered: null, correct: null })),
  ...over,
});
const figures = (node: React.ReactNode) => {
  const el = node as React.ReactElement<React.ComponentProps<typeof QuizFigures>>;
  expect(el.type).toBe(QuizFigures);
  return el.props;
};

describe("tileLinks", () => {
  const nav = {
    toolHome: (tool: string) => `/home/${tool}`,
    cardsHref: (names: string[]) => `/flashcards?start=1&n=${names.length}`,
  };
  const links = tileLinks(nav, "c 1");

  it("starts a quiz on the course, coming back to the hub on that course", () => {
    const entry = readEntry(new URL(links.quizStart(null), "http://x").searchParams);
    expect(links.quizStart(null).startsWith("/quiz?")).toBe(true);
    expect(entry).toMatchObject({ courseId: "c 1", concepts: [], start: true });
    expect(entry.back?.href).toBe("/study?course=c%201");
    // No concepts is the course too, never a quiz on nothing.
    expect(links.quizStart([])).toBe(links.quizStart(null));
  });

  it("starts a quiz on an exam's concepts, as the quiz reads a list of them", () => {
    const entry = readEntry(new URL(links.quizStart(["n1", "n2"]), "http://x").searchParams);
    expect(entry).toMatchObject({ courseId: "c 1", concepts: ["n1", "n2"], start: true });
    expect(entry.back?.href).toBe("/study?course=c%201");
  });

  it("takes the tools' homes and the started deck from the hub's nav", () => {
    expect([links.quizHome, links.cardsHome, links.guideHome]).toEqual(["/home/quiz", "/home/cards", "/home/guide"]);
    expect(links.cardsStart(["A", "B"])).toBe("/flashcards?start=1&n=2");
  });

  it("opens Flashcards with concepts picked and nothing started", () => {
    const params = new URL(links.cardsPick(["Big-O", "Sets | maps"]), "http://x").searchParams;
    expect(params.get("course")).toBe("c 1");
    expect(decodeConcepts(params.get(CONCEPTS_PARAM))).toEqual(["Big-O", "Sets | maps"]);
    expect(params.has("start")).toBe(false);
  });

  it("opens a guide in the reader, and a new guide for the selected exam", () => {
    expect(links.guideOpen("g 1")).toBe("/study/guide/g%201");
    expect(links.guideNew("e1")).toBe("/study/guide?course=c+1&assignment=e1");
    expect(links.guideNew(null)).toBe("/study/guide?course=c+1");
  });
});

describe("conceptsInScope", () => {
  it("is the exam's concepts in the course's order, else every concept", () => {
    expect(conceptsInScope(TOPICS, SCOPE).map(t => t.id)).toEqual(["a", "c"]);
    expect(conceptsInScope(TOPICS, null)).toBe(TOPICS);
  });
});

describe("quizTile", () => {
  const onAdjust = () => {};
  const base = { topics: TOPICS, scope: null, courseId: "c1", attempts: [], sessions: [], today: TODAY, links: LINKS, onAdjust };

  it("is a practice quiz on the whole course by default", () => {
    expect(quizTile(base)).toEqual({
      tool: "quiz",
      title: "Practice quiz",
      meta: "3 concepts",
      tag: { label: "Moves mastery", tone: "accent" },
      row: null,
      primary: { label: "Start quiz", href: "quiz-start:course" },
      // Adjust opens the quiz's setup over the hub: a button, not a link.
      secondary: { label: "Adjust", onClick: onAdjust, testId: "study-quiz-adjust" },
      all: { label: "All quizzes", href: "quiz-home" },
    });
  });

  it("counts and starts on the selected exam's concepts", () => {
    const tile = quizTile({ ...base, scope: SCOPE });
    expect(tile.meta).toBe("2 concepts");
    expect(tile.primary.href).toBe("quiz-start:a,c");
  });

  it("words one concept, and none", () => {
    expect(quizTile({ ...base, topics: [concept("a")] }).meta).toBe("1 concept");
    expect(quizTile({ ...base, topics: [] }).meta).toBe("No concepts yet");
  });

  it("shows the newest finished quiz of either kind, with its day, change and score", () => {
    const tile = quizTile({
      ...base,
      attempts: [attempt("q1", "a", day(3)), attempt("q2", "b", day(6), { score: 4, total: 5, p_delta: -0.04 })],
      sessions: [session("s1", day(5), [["a", 0.4, 0.5]])],
    });
    expect(tile.row).toMatchObject({ label: "Last quiz · Nov 6", name: "B" });
    expect(tile.row?.href).toBeUndefined();
    expect(figures(tile.row?.trailing)).toEqual({ delta: -4, deltaOf: "B", score: 80 });
  });

  it("a quiz v2 session opens its summary, titled as Recent Activity titles it, with its biggest change", () => {
    const tile = quizTile({
      ...base,
      sessions: [session("s 1", day(8, 9), [["a", 0.4, 0.46], ["b", 0.5, 0.38], ["c", null, 0.2]])],
    });
    expect(tile.row).toMatchObject({ label: "Last quiz · Today", name: "A · B +1 more", href: "/quiz/session/s%201" });
    expect(figures(tile.row?.trailing)).toEqual({ delta: -12, deltaOf: "B", score: 75 });
  });
});

describe("lastQuiz", () => {
  const base = { topics: TOPICS, scope: null, courseId: "c1", attempts: [], sessions: [], today: TODAY };

  it("on an exam, is only a quiz on one of the exam's concepts", () => {
    const records = {
      attempts: [attempt("q1", "b", day(7)), attempt("q2", "c", day(2))],
      // Made for the course, on a concept the exam does not cover.
      sessions: [session("s1", day(6), [["b", 0.4, 0.5]])],
    };
    expect(lastQuiz({ ...base, ...records, scope: SCOPE })).toMatchObject({ name: "C", when: "Nov 2" });
    expect(lastQuiz({ ...base, ...records })).toMatchObject({ name: "B", when: "Yesterday" });
  });

  it("on the whole course, takes a quiz made for the course or on one of its concepts, and no other's", () => {
    const other = attempt("q1", "zzz", day(7), { course_id: "c2" });
    expect(lastQuiz({ ...base, attempts: [other] })).toBeNull();
    expect(lastQuiz({ ...base, attempts: [{ ...other, course_id: "c1" }] })).toMatchObject({ name: "ZZZ" });
    expect(lastQuiz({ ...base, sessions: [session("s1", day(7), [], { course_id: "c2" })] })).toBeNull();
    expect(lastQuiz({ ...base, sessions: [session("s1", day(7), [], { course_id: "c1" })] })).toMatchObject({ name: "Your quiz" });
  });

  it("skips what did not finish or kept no score", () => {
    const attempts = [
      attempt("q1", "a", day(7), { status: "in_progress" }),
      attempt("q2", "a", day(7), { score: null }),
      attempt("q3", "a", day(7), { total: 0 }),
    ];
    expect(lastQuiz({ ...base, attempts, sessions: [session("s1", null, [["a", 0.1, 0.2]])] })).toBeNull();
  });

  it("keeps not recorded as not recorded: no score, no change", () => {
    const quiet = session("s1", day(7), [["a", 0.4, 0.4], ["b", null, null]], { answered: null, correct: null });
    expect(lastQuiz({ ...base, sessions: [quiet] })).toMatchObject({ score: null, delta: null });
    expect(quizTile({ ...base, sessions: [quiet], links: LINKS, onAdjust: () => {} }).row?.trailing).toBeUndefined();
    const flat = attempt("q1", "a", day(7), { p_delta: null });
    expect(lastQuiz({ ...base, attempts: [flat] })).toMatchObject({ score: 50, delta: null });
    expect(lastQuiz({ ...base, attempts: [{ ...flat, p_delta: 0.001 }] })).toMatchObject({ delta: null });
  });

  it("falls back to when an attempt was made, and to a plain name", () => {
    const row = lastQuiz({ ...base, attempts: [attempt("q1", "a", day(4), { completed_at: null, concept_name: "" })] });
    expect(row).toMatchObject({ when: "Nov 4", name: "Quiz", delta: null });
  });
});

describe("cardsTile", () => {
  const counts = (topics: Record<string, number>) =>
    cardCounts(Object.entries(topics).flatMap(([topic, n]) => Array.from({ length: n }, (_, i) => ({ id: `${topic}${i}`, topic }))));
  const next = (...due: string[]): StudyNext => ({
    due: due.map(id => ({ node_id: id, concept_name: id.toUpperCase() }) as PlannedConcept), misconceptions: [], ready: [],
  });
  const base = { topics: TOPICS, scope: null, courseLabel: "CS101", cardCount: counts({ A: 5, b: 3 }), learnerNext: null, links: LINKS };

  it("counts the scope's cards and the concepts that still have none", () => {
    expect(cardsTile(base)).toEqual({
      tool: "cards",
      title: "Card review",
      meta: "8 cards · 1 concept needs cards",
      tag: null,
      row: { label: "Set", name: "All of CS101", trailing: "8 cards", href: "cards-home" },
      primary: { label: "Practice cards", href: "cards-start:A,B" },
      secondary: { label: "Make cards", href: "cards-pick:C" },
      all: { label: "All sets", href: "cards-home" },
    });
  });

  it("follows the selected exam: its cards, its concepts, its name", () => {
    const tile = cardsTile({ ...base, scope: SCOPE });
    expect(tile.meta).toBe("5 cards · 1 concept needs cards");
    expect(tile.row).toMatchObject({ name: "Midterm 1", trailing: "5 cards", href: "cards-pick:A,C" });
    expect(tile.primary.href).toBe("cards-start:A");
  });

  it("words the line for one card, for several concepts without, and for none without", () => {
    expect(cardsTile({ ...base, cardCount: counts({ a: 1 }) }).meta).toBe("1 card · 2 concepts need cards");
    expect(cardsTile({ ...base, cardCount: counts({ a: 1, b: 1, c: 2 }) }).meta).toBe("4 cards");
  });

  it("does not count another deck's cards", () => {
    expect(cardsTile({ ...base, cardCount: counts({ a: 2, "Some other deck": 9 }) }).row?.trailing).toBe("2 cards");
  });

  it("with reviews due, says how many and about how long, and reviews those", () => {
    const tile = cardsTile({ ...base, learnerNext: next("c", "a", "not-this-course") });
    expect(tile.tag).toEqual({ label: "2 due · about 4 min", tone: "info" });
    // The minutes are the hub's own estimate, reworded.
    expect(quickReviewEstimate(2)).toBe("~ 4 min");
    expect(tile.primary).toEqual({ label: "Review cards", href: "cards-start:A,C" });
    expect(tile.secondary).toEqual({ label: "Make cards", href: "cards-pick:C" });
  });

  it("counts only the selected exam's due reviews", () => {
    const tile = cardsTile({ ...base, scope: SCOPE, learnerNext: next("b", "c") });
    expect(tile.tag?.label).toBe("1 due · about 2 min");
    expect(tile.primary.href).toBe("cards-start:C");
  });

  it("calls nothing due when learner-next has none, or was not read", () => {
    expect(cardsTile({ ...base, learnerNext: next() }).tag).toBeNull();
    expect(cardsTile({ ...base, learnerNext: next("b") , scope: SCOPE }).tag).toBeNull();
    expect(cardsTile(base).primary.label).toBe("Practice cards");
  });

  it("with no cards and nothing due, making them is the one action", () => {
    const tile = cardsTile({ ...base, cardCount: new Map() });
    expect(tile.meta).toBe("No cards yet");
    expect(tile.row?.trailing).toBe("0 cards");
    expect(tile.primary).toEqual({ label: "Make cards", href: "cards-pick:A,B,C" });
    expect(tile.secondary).toBeNull();
  });

  it("names the set for all concepts when the course has no label", () => {
    expect(cardsTile({ ...base, courseLabel: "" }).row?.name).toBe("All concepts");
  });

  it("asks only for the links it shows", () => {
    const links = { ...LINKS, cardsStart: vi.fn(LINKS.cardsStart), cardsPick: vi.fn(LINKS.cardsPick) };
    cardsTile({ ...base, links });
    expect(links.cardsPick).toHaveBeenCalledWith(["C"]);
  });
});

const NOW = new Date("2026-11-12T12:00:00Z");
const guide = (id: string, over: Partial<GuideCard> = {}): GuideCard => ({
  id, title: `Guide ${id}`, course_id: "c1", course_name: "Intro to CS", course_code: "CS101", semester: "Fall 2026",
  scope_kind: "exam", scope_label: "Midterm 2", goal: "exam_prep", depth: "standard", status: "ready",
  generated_at: "2026-11-10T12:00:00Z", created_at: "2026-11-10T11:58:00Z", saved_at: null, new_materials: 0,
  bars: [
    { title: "Loops", tier: "learning", weight: 30, read: false },
    { title: "Recursion", tier: "struggling", weight: 50, read: false },
    { title: "Variables", tier: "mastered", weight: 20, read: false },
  ],
  counts: { sections: 3, blocks: 7, practice: 2, minutes: 14 },
  ...over,
});

describe("pickGuide", () => {
  const guides = [
    guide("old-exam", { scope_label: "Midterm 1", generated_at: "2026-10-01T12:00:00Z" }),
    guide("new-exam", { scope_label: " midterm 1 ", generated_at: "2026-10-20T12:00:00Z" }),
    guide("course", { scope_kind: "course", scope_label: "Whole course", generated_at: "2026-11-11T12:00:00Z" }),
    guide("elsewhere", { course_id: "c2", scope_label: "Midterm 1", generated_at: "2026-11-12T08:00:00Z" }),
  ];

  it("is the newest guide made for the selected exam, by its label", () => {
    expect(pickGuide(guides, "c1", { title: "Midterm 1" })?.id).toBe("new-exam");
  });

  it("else the course's newest guide", () => {
    expect(pickGuide(guides, "c1", null)?.id).toBe("course");
    expect(pickGuide(guides, "c1", { title: "Final" })?.id).toBe("course");
  });

  it("does not take a whole-course guide for an exam of the same name", () => {
    const named = [guide("course", { scope_kind: "course", scope_label: "Final" }), guide("older", { scope_label: "Quiz 1", generated_at: "2026-09-01T12:00:00Z" })];
    expect(pickGuide([...named, guide("exam", { scope_kind: "assignment", scope_label: "Final", generated_at: "2026-08-01T12:00:00Z" })], "c1", { title: "Final" })?.id).toBe("exam");
  });

  it("is null for a course with no guide", () => {
    expect(pickGuide(guides, "c9", { title: "Midterm 1" })).toBeNull();
    expect(pickGuide([], "c1", null)).toBeNull();
  });
});

describe("guideTile", () => {
  const base = { guides: [guide("g1")], courseId: "c1", exam: null, now: NOW, links: LINKS };

  it("reads the guide as somewhere to carry on reading", () => {
    expect(guideTile(base)).toEqual({
      guide: {
        title: "Guide g1",
        madeLabel: "Made Nov 10",
        statusLabel: "",
        tags: ["Midterm 2", "Exam prep"],
        sectionsDone: 0,
        sectionsTotal: 3,
        next: "Loops",
        minutes: 14,
        action: "Start reading",
      },
      openHref: "guide:g1",
      newHref: "guide-new:course",
      allHref: "guide-home",
    });
  });

  it("made today, and names its depth when that is not the usual one", () => {
    const tile = guideTile({ ...base, guides: [guide("g1", { generated_at: "2026-11-12T09:00:00Z", depth: "cram" })] });
    expect(tile.guide).toMatchObject({ madeLabel: "Made today", tags: ["Midterm 2", "Cram sheet"] });
  });

  it("dates a guide still being written by its row, and says it is not finished", () => {
    const tile = guideTile({ ...base, guides: [guide("g1", { status: "generating", generated_at: null, bars: [], counts: { sections: 0, blocks: 0, practice: 0, minutes: 0 } })] });
    expect(tile.guide).toMatchObject({ madeLabel: "Made Nov 10", statusLabel: "Not finished", sectionsTotal: 0, next: null });
    expect(guideTile({ ...base, guides: [guide("g1", { status: "failed" })] }).guide?.statusLabel).toBe("Could not finish");
  });

  it("leaves the date out when the guide has none it can read, and a blank or repeated tag", () => {
    const tile = guideTile({ ...base, guides: [guide("g1", { generated_at: "not a date", scope_label: "", goal: "review" })] });
    expect(tile.guide).toMatchObject({ madeLabel: "", tags: ["Review"] });
    expect(guideTile({ ...base, guides: [guide("g1", { scope_label: "Exam prep" })] }).guide?.tags).toEqual(["Exam prep"]);
  });

  it("counts the read sections off the bars, offers the first unread one next, and words the button for where they are", () => {
    const readOnly = (...read: boolean[]) => guideTile({ ...base, guides: [guide("g1", {
      bars: ["Loops", "Recursion", "Variables"].map((title, i) => ({ title, tier: "learning" as const, weight: 30, read: read[i] ?? false })),
    })] }).guide;
    expect(readOnly(true)).toMatchObject({ sectionsDone: 1, sectionsTotal: 3, next: "Recursion", action: "Continue" });
    // Read out of order: the first one still unread is next.
    expect(readOnly(false, true)).toMatchObject({ sectionsDone: 1, next: "Loops", action: "Continue" });
    expect(readOnly(true, true, true)).toMatchObject({ sectionsDone: 3, next: null, action: "Read again" });
  });

  it("an unfinished guide says so whatever has been read", () => {
    const bars = [{ title: "Loops", tier: "learning" as const, weight: 30, read: true }];
    const tile = guideTile({ ...base, guides: [guide("g1", { status: "generating", bars })] });
    expect(tile.guide).toMatchObject({ statusLabel: "Not finished", sectionsDone: 1, sectionsTotal: 1 });
  });

  it("shows the selected exam's guide, and makes a new one for that exam", () => {
    const guides = [guide("newer", { scope_label: "Final" }), guide("mine", { scope_label: "Midterm 1", generated_at: "2026-10-01T12:00:00Z" })];
    const tile = guideTile({ ...base, guides, exam: { id: "e1", title: "Midterm 1" } });
    expect(tile.openHref).toBe("guide:mine");
    expect(tile.newHref).toBe("guide-new:e1");
  });

  it("with no guide for the course, is the empty box", () => {
    expect(guideTile({ ...base, guides: [guide("g1", { course_id: "c2" })], exam: { id: "e1", title: "Final" } })).toEqual({
      guide: null, openHref: null, newHref: "guide-new:e1", allHref: "guide-home",
    });
  });
});
