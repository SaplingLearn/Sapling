/**
 * The chat-first Tutor's artifacts are views of what exists (`tutor_chat`,
 * docs/learning-loop/w8-tutor-chat-port-map.md): these pin how the session's
 * state and the course's reads become artifacts, and that each kind shows
 * only when there is something in it.
 */
import { describe, expect, it } from "vitest";
import type { AttemptSummary } from "@/lib/quiz/types";
import type { GuideCard } from "@/lib/studyGuide/types";
import type { Note } from "@/lib/types";
import { closeParts, planRows, sessionArtifacts, type SessionArtifactsInput } from "./session";
import { courseArtifactsOf, decksOf, guidesOf, lessonOf, mistakesOf, notesOf, practiceOf } from "./useCourseArtifacts";
import { artifactLinks } from "./links";
import { artifactMeta, leanKind, sortArtifacts, varietyFirst, type Artifact } from "./model";

const PLAN = [
  { node_id: "a", concept_name: "Arrays", kind: "review" },
  { node_id: "b", concept_name: "Recursion", kind: "learn" },
  { node_id: "c", concept_name: "Linked lists", kind: "learn" },
];
const BASE: SessionArtifactsInput = {
  plan: PLAN, currentNodeId: "b", skills: [{ nodeId: "a", name: "Arrays", score: 0.9 }, { nodeId: "b", name: "Recursion", score: 0.4 }],
  starting: [], ladder: false, closed: false, hasMap: false, materials: null,
};

describe("the session's artifacts", () => {
  it("marks the plan done before the concept being taught, now on it, next after", () => {
    expect(planRows(BASE).map((r) => [r.id, r.state, r.score])).toEqual([["a", "done", 0.9], ["b", "now", 0.4], ["c", "next", null]]);
    expect(planRows({ ...BASE, currentNodeId: null }).map((r) => r.state)).toEqual(["next", "next", "next"]);
    expect(planRows({ ...BASE, closed: true }).map((r) => r.state)).toEqual(["done", "done", "done"]);
  });

  it("calls a passed concept done only when it was checked", () => {
    // the plan moved past all three (no question was ready), one was graded
    const past = planRows({ ...BASE, currentNodeId: null, cursor: 3, checked: ["a"] });
    expect(past.map((r) => r.state)).toEqual(["done", "skipped", "skipped"]);
    // wrapped up: the same rule, not a row of ticks
    expect(planRows({ ...BASE, closed: true, checked: ["b"] }).map((r) => r.state)).toEqual(["skipped", "done", "skipped"]);
    // mid-plan: the concept being taught stays "now" whether or not it has a graded answer yet
    expect(planRows({ ...BASE, cursor: 1, checked: ["b"] }).map((r) => r.state)).toEqual(["skipped", "now", "next"]);
  });

  it("has no plan before there is one, and no summary until the wrap-up", () => {
    expect(sessionArtifacts({ ...BASE, plan: null })).toEqual([]);
    const live = sessionArtifacts({ ...BASE, starting: [{ node_id: "a", p_known: 0.5 }] });
    expect(live.map((x) => x.kind)).toEqual(["plan"]);
  });

  it("sums up where each planned concept started once closed", () => {
    const out = sessionArtifacts({ ...BASE, closed: true, starting: [{ node_id: "a", p_known: 0.5 }, { node_id: "b", p_known: 0.1 }] });
    const summary = out.find((x) => x.kind === "summary") as Extract<Artifact, { kind: "summary" }>;
    expect(summary.rows.map((r) => [r.id, r.start, r.score])).toEqual([["a", 0.5, 0.9], ["b", 0.1, 0.4]]);
  });

  it("carries the close's readouts, its if-then plan and its summary into the summary", () => {
    const close = { stats: { graded_checks: 3, right_first_time: 2, hints_used: 1 }, close: { if_then: " If stuck, then base case first. ", summary: "Recursion moved up." } };
    const out = sessionArtifacts({ ...BASE, closed: true, starting: [{ node_id: "a", p_known: 0.5 }], close });
    expect(out.find((x) => x.kind === "summary")).toMatchObject({
      stats: { graded: 3, firstTime: 2, hints: 1 }, nextTime: "If stuck, then base case first.", recap: "Recursion moved up." });
    expect(closeParts(null)).toEqual({});
    expect(closeParts({ close: { if_then: "  " } })).toEqual({});
  });

  it("gives a material its counted pages", () => {
    const out = sessionArtifacts({ ...BASE, materials: [{ id: "d1", file_name: "L4.pdf", category: "slides", page_count: 14 }] });
    expect(out.find((x) => x.kind === "material")).toMatchObject({ pages: 14 });
  });

  it("lists the map only when drawn, and one artifact per material", () => {
    const out = sessionArtifacts({ ...BASE, hasMap: true, materials: [{ id: "d1", file_name: "Lecture 4.pdf", category: "slides" }] });
    expect(out.map((x) => x.id)).toEqual(["plan", "map", "material:d1"]);
  });
});

const card = (id: string, topic: string | null, course: string | null) => ({ id, topic, course_id: course, front: `F${id}`, back: `B${id}`, due_at: null });
const attempt = (quiz: string, concept: string, course: string): AttemptSummary =>
  ({ quiz_id: quiz, concept_node_id: concept, concept_name: concept.toUpperCase(), course_id: course, score: 3, total: 5, status: "completed", mastery_before: 0.2, mastery_after: 0.4 } as unknown as AttemptSummary);
const guide = (id: string, course: string, status: string): GuideCard =>
  ({ id, title: `Guide ${id}`, course_id: course, scope_label: "Midterm 1", status, new_materials: 0, bars: [{ title: "Trees", tier: "learning", weight: 1 }] } as unknown as GuideCard);
const note = (id: string): Note => ({ id, title: "", body: "Body text", last_summary: null, updated_at: "2026-11-20T00:00:00Z" } as unknown as Note);

describe("the course's artifacts", () => {
  it("makes one deck per topic of the course's cards, in the shape the Flashcards review takes", () => {
    const decks = decksOf([card("1", "Trees", "cs"), card("2", "Trees", "cs"), card("3", " ", "cs"), card("4", "Trees", "other")], "cs");
    expect(decks.map((d) => [d.title, d.cards.length])).toEqual([["Trees flashcards", 2], ["Cards flashcards", 1]]);
    const [deck] = decksOf([{ ...card("c1", "Trees", "cs"), due_at: "2026-12-01T09:00:00Z" }], "cs");
    expect(deck.cards[0]).toEqual({ id: "c1", course_id: "cs", topic: "Trees", front: "Fc1", back: "Bc1", due_at: "2026-12-01T09:00:00Z" });
  });

  it("keeps only ready guides of the course, as a reference to the guide", () => {
    const [g] = guidesOf([guide("g1", "cs", "ready"), guide("g2", "cs", "generating"), guide("g3", "x", "ready")], "cs");
    expect(g).toMatchObject({ id: "guide:g1", guideId: "g1", card: { scope_label: "Midterm 1" } });
    expect(guidesOf([guide("g2", "cs", "generating")], "cs")).toEqual([]);
  });

  it("practice: a run on the plan's concepts (with the attempts on them), else the course's attempts", () => {
    const tries = [attempt("q1", "a", "cs"), attempt("q2", "z", "cs"), attempt("q3", "a", "x")];
    expect(practiceOf(tries, "cs")[0]).toMatchObject({ conceptIds: [] });
    expect(practiceOf(tries, "cs")[0].attempts.map((t) => t.quiz_id)).toEqual(["q1", "q2"]);
    const plan = practiceOf(tries, "cs", new Set(["a", "b"]))[0];
    expect(plan.conceptIds).toEqual(["a", "b"]);
    expect(plan.attempts.map((t) => t.quiz_id)).toEqual(["q1"]);
    // a plan with nothing practised yet is still something to run
    expect(practiceOf([], "cs", new Set(["nope"]))[0]).toMatchObject({ conceptIds: ["nope"], attempts: [] });
    expect(artifactMeta(plan)).toBe("2 concepts");
    expect(practiceOf([], "cs")).toEqual([]);
    // hide_quiz: the attempts, nothing to run
    expect(practiceOf(tries, "cs", new Set(["a"]), false)[0]).toMatchObject({ conceptIds: [] });
    expect(practiceOf([], "cs", new Set(["a"]), false)).toEqual([]);
  });

  it("names an untitled note, and lists nothing before the reads land", () => {
    expect(notesOf([note("n1")])[0]).toMatchObject({ title: "Untitled note", noteId: "n1", body: "Body text" });
    expect(courseArtifactsOf(null, "cs")).toEqual([]);
    const all = courseArtifactsOf({ cards: [card("1", "Trees", "cs")], notes: [note("n1")], guides: [guide("g1", "cs", "ready")], attempts: [attempt("q1", "a", "cs")] }, "cs");
    expect(sortArtifacts(all).map((x) => x.kind)).toEqual(["flashcards", "practice", "notes", "guide"]);
    expect(all.map(artifactMeta)).toEqual(["1 card", "1 quiz", "Notes", "Midterm 1"]);
  });

  it("says the kind under a title only when the title doesn't", () => {
    expect(leanKind("Recursion flashcards", "Flashcards")).toBe("");
    expect(leanKind("Arrays vs. linked lists", "Diagram")).toBe("Diagram");
    expect(leanKind("Recursion notes", "Notes \u00b7 Nov 20")).toBe("Nov 20");
  });
});

describe("where artifacts link out", () => {
  it("links to each place only while it is shown", () => {
    const on = artifactLinks("cs", { study: true, quiz: true });
    expect(on.flashcards).toContain("/flashcards");
    expect(on.quiz).toMatch(/^\/quiz\?course=cs&from=link/);
    expect(on.newGuide).toBe("/study/guide?course=cs");
    expect(on.guide("g 1")).toBe("/study/guide/g%201");
    const off = artifactLinks("cs", { study: false, quiz: false });
    expect([off.flashcards, off.quiz, off.newGuide, off.guide("g1")]).toEqual([null, null, null, null]);
  });
});

describe("the backend's artifacts (§13 A154)", () => {
  it("draws a stored lesson artifact with its stored id, and drops an unknown kind", () => {
    const row = { id: "a1", course_id: "cs", session_id: null, kind: "trace" as const, title: "", topic: "fact(2)",
      content: { code: "def f():\n  pass", steps: [{ line: 0, frames: [{ call: "f()", state: "running" }], caption: "Starts." }] }, created_at: "" };
    expect(lessonOf(row)).toMatchObject({ kind: "trace", id: "made:a1", storedId: "a1", title: "fact(2)", code: "def f():\n  pass" });
    expect(lessonOf({ ...row, kind: "poster" as never })).toBeNull();
    // a body missing a list still draws (an empty one), never throws
    expect(lessonOf({ ...row, kind: "sheet", content: {} })).toMatchObject({ takeaways: [], traps: [] });
  });

  it("reads a result, line tags and a template, dropping what is malformed", () => {
    const base = { id: "a2", course_id: "cs", session_id: null, title: "", topic: "t", created_at: "" };
    expect(lessonOf({ ...base, kind: "example", content: { problem: "p", steps: [], result: "It returns 6." } })).toMatchObject({ result: "It returns 6." });
    expect(lessonOf({ ...base, kind: "trace", content: { code: "a", steps: [], tags: { "0": "base case", "1": 7 } } })).toMatchObject({ tags: { "0": "base case" } });
    expect(lessonOf({ ...base, kind: "trace", content: { code: "a", steps: [], tags: ["x"] } })).toMatchObject({ tags: {} });
    expect(lessonOf({ ...base, kind: "sheet", content: { takeaways: [], template: { title: "Shape", code: "def f(): ...", tags: { "0": "head" } } } }))
      .toMatchObject({ template: { title: "Shape", code: "def f(): ...", tags: { "0": "head" } } });
    expect(lessonOf({ ...base, kind: "sheet", content: { takeaways: [], template: { title: "No code" } } })).toMatchObject({ template: null });
  });

  it("keeps where a miss was made", () => {
    const [log] = mistakesOf([{ id: "q:0", concept: "Trees", when: null, question: "Q?", yours: "A", right: "B", why: null, source: "quiz" }]);
    expect(log.items[0].source).toBe("quiz");
  });

  it("makes one mistake log when there are misses, none otherwise", () => {
    expect(mistakesOf([])).toEqual([]);
    const [log] = mistakesOf([{ id: "q:0", concept: "Trees", when: "2026-11-29T10:00:00Z", question: "Q?", yours: "A", right: "B", why: null }]);
    expect(log.items[0]).toMatchObject({ question: "Q?", yours: "A", right: "B", concept: "Trees" });
    expect(log.items[0].when).not.toBe("");
  });
});

describe("varietyFirst", () => {
  const deck = (id: string): Artifact => ({ kind: "flashcards", id, title: id, topic: id, cards: [] } as unknown as Artifact);
  const note = { kind: "notes", id: "n1", title: "Notes", noteId: "n1", summary: null, body: "", updatedAt: "" } as unknown as Artifact;
  const mistakes = { kind: "mistakes", id: "m", title: "Mistake log", items: [] } as unknown as Artifact;

  it("shows one of each kind before a second of any", () => {
    const list = [deck("d1"), deck("d2"), deck("d3"), note, mistakes];
    expect(varietyFirst(list, 3).map((a) => a.kind)).toEqual(["flashcards", "mistakes", "notes"]);
    expect(varietyFirst(list, 5).map((a) => a.id)).toEqual(["d1", "m", "n1", "d2", "d3"]);
  });
});

