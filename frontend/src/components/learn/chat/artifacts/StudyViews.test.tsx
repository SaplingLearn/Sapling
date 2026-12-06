// @vitest-environment jsdom
/**
 * The pane mounts the REAL features for flashcards, a study guide and practice
 * (owner decision: no lookalikes). Here the features themselves are stand-ins
 * that show what they were handed; each feature's embedded mode is pinned in
 * its own tests (Review.embedded, GuideReader.embedded,
 * useQuizSession.embedded).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/flashcards/review/Review", () => ({
  Review: ({ deck, embedded }: { deck: { id: string }[]; embedded?: { href: string | null } }) => (
    <div data-testid="real-review" data-deck={deck.map((c) => c.id).join(",")} data-href={embedded?.href ?? ""} />
  ),
}));
vi.mock("@/components/studyGuide/reader/GuideReader", () => ({
  GuideReader: ({ guideId, embedded }: { guideId: string; embedded?: { href: string | null } }) => (
    <div data-testid="real-reader" data-guide={guideId} data-href={embedded?.href ?? ""} />
  ),
}));
vi.mock("@/components/quiz/question/QuizQuestion", () => ({
  QuizQuestion: ({ concept, embedded, session }: { concept: { name: string }; embedded?: boolean; session: { phase: string } }) => (
    <div data-testid="real-question" data-concept={concept.name} data-embedded={String(embedded)} data-phase={session.phase} />
  ),
}));
vi.mock("@/components/quiz/results/QuizResults", () => ({ QuizResults: () => <div data-testid="real-results" /> }));

const quizApi = vi.hoisted(() => ({
  fetchQuizConfig: vi.fn(), generateQuiz: vi.fn(), answerQuestion: vi.fn(), submitQuiz: vi.fn(),
  getAttempt: vi.fn(), listAttempts: vi.fn(), describeConcept: vi.fn(),
}));
vi.mock("@/lib/quiz/api", () => quizApi);
const graph = vi.hoisted(() => ({ getGraph: vi.fn(), getCourses: vi.fn(), fetchGamificationMe: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), ...graph }));

import type { AttemptSummary } from "@/lib/quiz/types";
import type { GuideCard } from "@/lib/studyGuide/types";
import { resetQuizConfigCache } from "@/lib/quiz/useQuizConfig";
import { ArtifactView, type ArtifactLinks } from "./ArtifactView";
import { PRACTICE_COPY } from "./PracticeRun";
import type { Artifact, Mistake } from "./model";
import { MISTAKES_COPY, NOTES_COPY } from "./StudyViews";

const LINKS: ArtifactLinks = {
  flashcards: "/flashcards?course=cs", quiz: "/quiz?course=cs&from=link",
  guide: (id) => `/study/guide/${id}`, notes: (id) => `/notetaker?note=${encodeURIComponent(id)}`,
};
const view = (a: Artifact, links: ArtifactLinks = LINKS) => render(<ArtifactView a={a} links={links} word={() => ""} onOpen={vi.fn()} />);
const attempt = (quiz: string, name: string, score: number | null): AttemptSummary =>
  ({ quiz_id: quiz, concept_node_id: quiz, concept_name: name, course_id: "cs", score, total: 5, status: score == null ? "in_progress" : "completed" } as unknown as AttemptSummary);

beforeEach(() => {
  resetQuizConfigCache();
  quizApi.fetchQuizConfig.mockResolvedValue({ num_questions: { min: 1, max: 10, options: [5] }, difficulties: ["medium"], question_types: ["multiple_choice"] });
  quizApi.generateQuiz.mockReturnValue(new Promise(() => {}));
  graph.getGraph.mockResolvedValue({ nodes: [
    { id: "n1", concept_name: "Recursion", course_id: "cs", mastery_tier: "learning", mastery_score: 0.4 },
    { id: "n2", concept_name: "Trees", course_id: "cs", mastery_tier: "unexplored", mastery_score: 0 }], edges: [], stats: {} });
  graph.getCourses.mockResolvedValue({ courses: [{ course_id: "cs", course_code: "CS 111", course_name: "Intro", color: "var(--brand-forest)" }] });
  graph.fetchGamificationMe.mockResolvedValue(null);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe("flashcards", () => {
  it("is the Flashcards review on the deck, linking out to Flashcards (or nowhere while it is hidden)", () => {
    view({ kind: "flashcards", id: "cards:Trees", title: "Trees flashcards", topic: "Trees", cards: [
      { id: "c1", front: "Q1", back: "A1", topic: "Trees" }, { id: "c2", front: "Q2", back: "A2", topic: "Trees" }] });
    const review = within(screen.getByTestId("artifact-flashcards")).getByTestId("real-review");
    expect(review.dataset.deck).toBe("c1,c2");
    expect(review.dataset.href).toBe("/flashcards?course=cs");
    cleanup();
    view({ kind: "flashcards", id: "d", title: "d", topic: "T", cards: [] }, { ...LINKS, flashcards: null });
    expect(screen.getByTestId("real-review").dataset.href).toBe("");
  });
});

describe("a study guide", () => {
  it("is the Study reader, opened by the guide's id", () => {
    view({ kind: "guide", id: "guide:g1", title: "Midterm", guideId: "g1", card: { id: "g1" } as GuideCard });
    const reader = within(screen.getByTestId("artifact-guide")).getByTestId("real-reader");
    expect(reader.dataset.guide).toBe("g1");
    expect(reader.dataset.href).toBe("/study/guide/g1");
  });
});

describe("practice", () => {
  const PRACTICE: Artifact = { kind: "practice", id: "practice", title: "Practice", conceptIds: ["n1", "n2"],
    attempts: [attempt("q1", "Recursion", 4), attempt("q2", "Trees", 1), attempt("q3", "Trees", null)] };

  it("starts a real quiz on the plan's first concept, in the quiz's own question screen, embedded", async () => {
    view(PRACTICE);
    const setup = screen.getByTestId("artifact-practice-setup");
    expect(setup.textContent).toContain(PRACTICE_COPY.planLabel(2));
    await waitFor(() => expect(setup.textContent).toContain("Recursion"));
    fireEvent.click(screen.getByTestId("artifact-practice-start"));
    expect(quizApi.generateQuiz).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", conceptNodeId: "n1" }));
    // written first (the quiz's own generating screen), then its question screen
    expect((await screen.findByTestId("real-question")).dataset.phase).toBe("generating");
    cleanup();
    quizApi.generateQuiz.mockResolvedValue({ quiz_id: "a1", requested_difficulty: "medium", resolved_difficulty: "medium", requested_count: 5, delivered_count: 5,
      questions: [{ id: 1, question: "Q?", options: [{ label: "A", text: "a" }, { label: "B", text: "b" }], difficulty: "medium" }] });
    view(PRACTICE);
    fireEvent.click(await screen.findByTestId("artifact-practice-start"));
    const question = await screen.findByTestId("real-question");
    expect(question.dataset).toMatchObject({ concept: "Recursion", embedded: "true", phase: "active" });
  });

  it("lists the earlier attempts, marked, and links out to Quiz", () => {
    view(PRACTICE);
    const earlier = screen.getByTestId("artifact-practice-earlier");
    expect(earlier.textContent).toContain(PRACTICE_COPY.earlier);
    expect(earlier.textContent).toContain(PRACTICE_COPY.score(4, 5));
    expect(earlier.textContent).toContain(PRACTICE_COPY.unfinished);
    expect(screen.getByTestId("artifact-practice-open").getAttribute("href")).toBe(LINKS.quiz);
  });

  it("has nothing to run without a plan, or while Quiz is hidden", () => {
    view({ ...PRACTICE, conceptIds: [] } as Artifact);
    expect(screen.queryByTestId("artifact-practice-run")).toBeNull();
    expect(screen.getByTestId("artifact-practice-earlier")).toBeTruthy();
    cleanup();
    view(PRACTICE, { ...LINKS, quiz: null });
    expect(screen.queryByTestId("artifact-practice-run")).toBeNull();
    expect(screen.queryByTestId("artifact-practice-open")).toBeNull();
  });
});

describe("a note", () => {
  const NOTE: Artifact = { kind: "notes", id: "note:n1", title: "Lecture 9", noteId: "n 1", summary: "Arrays index in O(1).",
    body: "## Linked lists\n\n- A **node** holds `next`.\n- Inserting at the head is O(1).", updatedAt: "2026-11-28T10:00:00Z" };

  it("reads as prose: the summary as its lead, the body's Markdown rendered, a link out to the Notetaker", async () => {
    view(NOTE);
    const note = screen.getByTestId("artifact-notes");
    expect(within(note).getByRole("heading", { name: "Lecture 9" })).toBeTruthy();
    const body = screen.getByTestId("artifact-notes-body");
    await waitFor(() => expect(within(body).getByRole("heading", { name: "Linked lists" })).toBeTruthy());
    expect(within(note).getByRole("region", { name: NOTES_COPY.lead }).textContent).toContain("Arrays index in O(1).");
    expect(within(body).getAllByRole("listitem")).toHaveLength(2);
    expect(body.textContent).not.toContain("**");
    expect(screen.getByTestId("artifact-notes-open").getAttribute("href")).toBe("/notetaker?note=n%201");
  });

  it("has no link out while the Notetaker is hidden", () => {
    view(NOTE, { ...LINKS, notes: () => null });
    expect(screen.queryByTestId("artifact-notes-open")).toBeNull();
  });

  it("has no lead without a summary, and says so when the body is empty", () => {
    view({ ...NOTE, summary: null, body: "  " } as Artifact);
    expect(screen.queryByTestId("artifact-notes-summary")).toBeNull();
    expect(screen.getByTestId("artifact-notes").textContent).toContain(NOTES_COPY.empty);
  });
});

describe("the mistake log", () => {
  const miss = (id: string, concept: string, extra: Partial<Mistake> = {}): Mistake =>
    ({ id, concept, when: "Nov 30", question: `${id}?`, yours: "A. wrong", right: "B. right", why: `Because ${id}.`, source: "quiz", ...extra });
  const LOG: Artifact = { kind: "mistakes", id: "mistakes", title: "Mistake log", items: [
    miss("m1", "Trees"), miss("m2", "Recursion"), miss("m3", "Recursion", { why: "B. Right" }), miss("m4", "Trees"), miss("m5", "Recursion")] };

  it("says which answer was yours and which was right in words, and why", () => {
    view(LOG);
    const m1 = screen.getByTestId("artifact-mistake-m1");
    expect(m1.textContent).toContain(`${MISTAKES_COPY.yours}: A. wrong`);
    expect(m1.textContent).toContain(`${MISTAKES_COPY.right}: B. right`);
    expect(m1.textContent).toContain("Because m1.");
    expect(m1.textContent).toContain("Nov 30 · from Quiz");
    // A why that only repeats the right answer is not shown again.
    expect(screen.getByTestId("artifact-mistake-m3").textContent).not.toContain(MISTAKES_COPY.why);
  });

  it("groups the misses by concept, the most missed first, and filters to one", () => {
    view(LOG);
    expect(screen.getByTestId("artifact-mistakes").textContent).toContain(MISTAKES_COPY.count(5, 2));
    const groups = () => screen.getAllByTestId("artifact-mistakes-group").map((g) => g.getAttribute("aria-label"));
    expect(groups()).toEqual(["Recursion", "Trees"]);
    expect(within(screen.getAllByTestId("artifact-mistakes-group")[0]).getAllByRole("listitem").map((li) => li.dataset.testid))
      .toEqual(["artifact-mistake-m2", "artifact-mistake-m3", "artifact-mistake-m5"]);
    const trees = screen.getByTestId("artifact-mistakes-filter-Trees");
    fireEvent.click(trees);
    expect(trees.getAttribute("aria-pressed")).toBe("true");
    expect(groups()).toEqual(["Trees"]);
    fireEvent.click(screen.getByTestId("artifact-mistakes-filter-all"));
    expect(groups()).toEqual(["Recursion", "Trees"]);
  });

  it("names the concept on each miss when there is only one, and says when nothing is missed", () => {
    view({ ...LOG, items: [miss("m1", "Trees")] } as Artifact);
    expect(screen.queryByTestId("artifact-mistakes-filter")).toBeNull();
    expect(screen.getByTestId("artifact-mistake-m1").textContent).toContain("Trees · Nov 30 · from Quiz");
    cleanup();
    view({ ...LOG, items: [] } as Artifact);
    expect(screen.getByTestId("artifact-mistakes").textContent).toContain(MISTAKES_COPY.none);
  });
});
