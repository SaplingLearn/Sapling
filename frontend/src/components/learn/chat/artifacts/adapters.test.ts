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
import { planRows, sessionArtifacts, type SessionArtifactsInput } from "./session";
import { courseArtifactsOf, decksOf, guidesOf, lessonOf, mistakesOf, notesOf, practiceOf, savedOf } from "./useCourseArtifacts";
import { artifactLinks } from "./links";
import { artifactMeta, artifactPreview, sortArtifacts, type Artifact } from "./model";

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

  it("lists the map only when drawn, and one artifact per material", () => {
    const out = sessionArtifacts({ ...BASE, hasMap: true, materials: [{ id: "d1", file_name: "Lecture 4.pdf", category: "slides" }] });
    expect(out.map((x) => x.id)).toEqual(["plan", "map", "material:d1"]);
  });
});

const card = (id: string, topic: string | null, course: string | null) => ({ id, topic, course_id: course, front: `F${id}`, back: `B${id}`, last_rating: null });
const attempt = (quiz: string, concept: string, course: string): AttemptSummary =>
  ({ quiz_id: quiz, concept_node_id: concept, concept_name: concept.toUpperCase(), course_id: course, score: 3, total: 5, status: "completed", mastery_before: 0.2, mastery_after: 0.4 } as unknown as AttemptSummary);
const guide = (id: string, course: string, status: string): GuideCard =>
  ({ id, title: `Guide ${id}`, course_id: course, scope_label: "Midterm 1", status, new_materials: 0, bars: [{ title: "Trees", tier: "learning", weight: 1 }] } as unknown as GuideCard);
const note = (id: string): Note => ({ id, title: "", body: "Body text", last_summary: null, updated_at: "2026-11-20T00:00:00Z" } as unknown as Note);

describe("the course's artifacts", () => {
  it("makes one deck per topic of the course's cards", () => {
    const decks = decksOf([card("1", "Trees", "cs"), card("2", "Trees", "cs"), card("3", " ", "cs"), card("4", "Trees", "other")], "cs");
    expect(decks.map((d) => [d.title, d.cards.length])).toEqual([["Trees flashcards", 2], ["Cards flashcards", 1]]);
  });

  it("keeps only ready guides of the course, and practice on the course (and the plan's concepts)", () => {
    expect(guidesOf([guide("g1", "cs", "ready"), guide("g2", "cs", "generating"), guide("g3", "x", "ready")], "cs").map((g) => g.id)).toEqual(["guide:g1"]);
    const tries = [attempt("q1", "a", "cs"), attempt("q2", "z", "cs"), attempt("q3", "a", "x")];
    expect(practiceOf(tries, "cs")[0].attempts.map((t) => t.quiz_id)).toEqual(["q1", "q2"]);
    expect(practiceOf(tries, "cs", new Set(["a"]))[0].attempts.map((t) => t.quiz_id)).toEqual(["q1"]);
    expect(practiceOf(tries, "cs", new Set(["nope"]))).toEqual([]);
  });

  it("names an untitled note, and lists nothing before the reads land", () => {
    expect(notesOf([note("n1")])[0]).toMatchObject({ title: "Untitled note", noteId: "n1", body: "Body text" });
    expect(courseArtifactsOf(null, "cs")).toEqual([]);
    const all = courseArtifactsOf({ cards: [card("1", "Trees", "cs")], notes: [note("n1")], guides: [guide("g1", "cs", "ready")], attempts: [attempt("q1", "a", "cs")] }, "cs");
    expect(sortArtifacts(all).map((x) => x.kind)).toEqual(["flashcards", "practice", "notes", "guide"]);
    expect(all.map(artifactMeta)).toEqual(["1 card", "1 quiz", "Notes", "Midterm 1"]);
    expect(artifactPreview(all[0])).toBe("F1");
  });
});

describe("where artifacts link out", () => {
  it("links to each place only while it is shown", () => {
    const on = artifactLinks("cs", { study: true, quiz: true, library: true });
    expect(on.flashcards).toContain("/flashcards");
    expect(on.quiz).toMatch(/^\/quiz\?course=cs&from=link/);
    expect(on.newGuide).toBe("/study/guide?course=cs");
    expect(on.guide("g 1")).toBe("/study/guide/g%201");
    expect(on.note("n1")).toBe("/notetaker?note=n1");
    expect(on.library).toBe("/library");
    const off = artifactLinks("cs", { study: false, quiz: false, library: false });
    expect([off.flashcards, off.quiz, off.newGuide, off.library]).toEqual([null, null, null, null]);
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

  it("makes one mistake log when there are misses, none otherwise", () => {
    expect(mistakesOf([])).toEqual([]);
    const [log] = mistakesOf([{ id: "q:0", concept: "Trees", when: "2026-11-29T10:00:00Z", question: "Q?", yours: "A", right: "B", why: null }]);
    expect(log.items[0]).toMatchObject({ question: "Q?", yours: "A", right: "B", concept: "Trees" });
    expect(log.items[0].when).not.toBe("");
  });

  it("lists saved replies by their own id", () => {
    expect(savedOf([{ id: "s1", session_id: "ses", course_id: "cs", title: "", content: "Base case first.", created_at: "" }]))
      .toEqual([{ kind: "saved", id: "saved:s1", savedId: "s1", title: "Saved reply", content: "Base case first.", createdAt: "" }]);
  });
});
