import { describe, expect, it } from "vitest";
import type { AttemptSummary, PlannedConcept } from "@/lib/quiz/types";
import { readEntry } from "@/lib/quizV2/entry";
import type { QuizV2HistoryRow } from "@/lib/quizV2/types";
import type { StudyNext } from "@/lib/studyApi";
import type { GuideCard } from "@/lib/studyGuide/types";
import { CONCEPTS_PARAM, decodeConcepts } from "@/lib/toolHrefs";
import { cardCounts } from "../hubModel";
import type { Concept, ExamScope, Status } from "../studyModel";
import {
  cardsStatus,
  conceptsInScope,
  guideProgress,
  guideStatus,
  lastQuiz,
  pickGuide,
  quizStatus,
  readAction,
  tileLinks,
  toolPages,
  type TileLinks,
} from "./tilesModel";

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
    const flat = attempt("q1", "a", day(7), { p_delta: null });
    expect(lastQuiz({ ...base, attempts: [flat] })).toMatchObject({ score: 50, delta: null });
    expect(lastQuiz({ ...base, attempts: [{ ...flat, p_delta: 0.001 }] })).toMatchObject({ delta: null });
  });

  it("falls back to when an attempt was made, and to a plain name", () => {
    const row = lastQuiz({ ...base, attempts: [attempt("q1", "a", day(4), { completed_at: null, concept_name: "" })] });
    expect(row).toMatchObject({ when: "Nov 4", name: "Quiz", delta: null });
  });
});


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

/** The fixture guide's three sections, the first `read` of them read. */
const BARS = (read: number) => guide("x").bars.map((bar, i) => ({ ...bar, read: i < read }));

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


describe("the cards' status lines", () => {
  const counts = (topics: Record<string, number>) =>
    cardCounts(Object.entries(topics).flatMap(([topic, n]) => Array.from({ length: n }, (_, i) => ({ id: `${topic}${i}`, topic }))));
  const next = (...due: string[]): StudyNext => ({
    due: due.map(id => ({ node_id: id, concept_name: id.toUpperCase() }) as PlannedConcept), misconceptions: [], ready: [],
  });

  it("Quiz: the last score in scope, else when the last quiz was, else the concepts it would cover", () => {
    const last = lastQuiz({ topics: TOPICS, scope: null, courseId: "c1", attempts: [attempt("q", "a", day(7))], sessions: [], today: TODAY });
    expect(quizStatus(last, 3)).toBe("Last score 50%");
    expect(quizStatus({ at: 1, when: "Yesterday", name: "A", score: null, delta: null }, 3)).toBe("Last quiz yesterday");
    expect(quizStatus({ at: 1, when: "Nov 2", name: "A", score: null, delta: null }, 3)).toBe("Last quiz Nov 2");
    expect(quizStatus(null, 3)).toBe("3 concepts, no quiz yet");
    expect(quizStatus(null, 0)).toBe("No concepts yet");
  });

  it("Flashcards: what is waiting to review, then the cards, or the concepts that still have none", () => {
    const base = { topics: TOPICS, scope: null, cardCount: counts({ A: 5, b: 3 }), learnerNext: null };
    expect(cardsStatus(base)).toBe("8 cards · 1 concept needs cards");
    expect(cardsStatus({ ...base, cardCount: counts({ A: 1, B: 1, C: 1 }) })).toBe("3 cards");
    expect(cardsStatus({ ...base, learnerNext: next("a", "b") })).toBe("2 to review · 8 cards");
    // The exam's own: its concepts' cards and its reviews only.
    expect(cardsStatus({ ...base, scope: SCOPE, learnerNext: next("a", "b") })).toBe("1 to review · 5 cards");
    expect(cardsStatus({ ...base, cardCount: counts({}) })).toBe("No cards yet");
    expect(cardsStatus({ ...base, cardCount: counts({}), learnerNext: next("c") })).toBe("1 to review · no cards yet");
    // Never "due" (owner's copy rule).
    expect(cardsStatus({ ...base, learnerNext: next("a") })).not.toMatch(/due/);
  });

  it("Study guide: where the student is in it, that it is unfinished, or that there is none", () => {
    expect(guideStatus(guide("g", { bars: BARS(0) }), null)).toBe("3 sections, not started");
    expect(guideStatus(guide("g", { bars: BARS(1) }), null)).toBe("Section 2 of 3");
    expect(guideStatus(guide("g", { bars: BARS(3) }), null)).toBe("Read through");
    expect(guideStatus(guide("g", { status: "generating", bars: BARS(1) }), null)).toBe("Not finished");
    expect(guideStatus(guide("g", { status: "failed" }), null)).toBe("Could not finish");
    expect(guideStatus(null, { title: "Midterm 1" })).toBe("No guide for Midterm 1 yet");
    expect(guideStatus(null, null)).toBe("No guides yet");
  });

  it("reads a guide's progress off its bars, and words its button for where the student is", () => {
    expect(guideProgress(guide("g", { bars: BARS(1) }))).toEqual({ done: 1, total: 3, next: "Recursion" });
    expect(readAction(0, 3)).toBe("Start reading");
    expect(readAction(1, 3)).toBe("Continue reading");
    expect(readAction(3, 3)).toBe("Read again");
  });

  it("names each tool's own page", () => {
    expect(toolPages(LINKS)).toEqual({
      quiz: { label: "All quizzes", href: "quiz-home" },
      cards: { label: "All sets", href: "cards-home" },
      guide: { label: "All guides", href: "guide-home" },
    });
  });
});
