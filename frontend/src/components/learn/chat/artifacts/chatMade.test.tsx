// @vitest-environment jsdom
/**
 * What a chat makes when asked (docs/design/tutor-artifacts-in-chat.md), as
 * the pane lists and opens it: every kind's row, from the E2E lane's
 * function-mode outputs (__fixtures__/chatMade.ts), becomes the artifact its
 * existing view draws (the four lessons; a deck in the real Review; a
 * practice set in the real quiz run), listed under "This session".
 */
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/flashcards/review/Review", () => ({
  Review: ({ deck }: { deck: { id: string }[] }) => <div data-testid="real-review" data-deck={deck.map((c) => c.id).join(",")} />,
}));
vi.mock("@/components/quiz/question/QuizQuestion", () => ({ QuizQuestion: () => <div data-testid="real-question" /> }));
vi.mock("@/components/quiz/results/QuizResults", () => ({ QuizResults: () => <div data-testid="real-results" /> }));
const quizApi = vi.hoisted(() => ({
  fetchQuizConfig: vi.fn(), generateQuiz: vi.fn(), answerQuestion: vi.fn(), submitQuiz: vi.fn(),
  getAttempt: vi.fn(), listAttempts: vi.fn(),
}));
vi.mock("@/lib/quiz/api", () => quizApi);
const graph = vi.hoisted(() => ({ getGraph: vi.fn(), getCourses: vi.fn(), fetchGamificationMe: vi.fn() }));
vi.mock("@/lib/api", async (orig) => ({ ...(await orig<typeof import("@/lib/api")>()), ...graph }));

import type { AttemptSummary } from "@/lib/quiz/types";
import { resetQuizConfigCache } from "@/lib/quiz/useQuizConfig";
import { ArtifactPane } from "./ArtifactPane";
import type { ArtifactLinks } from "./ArtifactView";
import type { Artifact } from "./model";
import { artifactIdOf, courseArtifactsOf, practiceRefOf, withDeckRefs } from "./useCourseArtifacts";
import { COURSE, DECK_CARDS, E2E_TUTOR_ARTIFACTS, MADE_ROWS, NODE, SESSION, TOPIC } from "./__fixtures__/chatMade";

const LINKS: ArtifactLinks = { flashcards: "/flashcards?course=cs", quiz: "/quiz?course=cs", guide: (id) => `/study/guide/${id}` };
const attempt = (quiz: string, node: string, course = COURSE): AttemptSummary =>
  ({ quiz_id: quiz, concept_node_id: node, concept_name: TOPIC, course_id: course, score: 3, total: 5, status: "completed", created_at: "2026-12-01T10:00:00Z", completed_at: "2026-12-01T10:00:00Z" } as unknown as AttemptSummary);
const ATTEMPTS = [attempt("q1", NODE), attempt("q2", "other"), attempt("q3", NODE, "elsewhere")];

beforeEach(() => {
  resetQuizConfigCache();
  quizApi.fetchQuizConfig.mockResolvedValue({ num_questions: { min: 1, max: 10, options: [5] }, difficulties: ["medium"], question_types: ["multiple_choice"] });
  graph.getGraph.mockResolvedValue({ nodes: [{ id: NODE, concept_name: TOPIC, course_id: COURSE, mastery_tier: "learning", mastery_score: 0.4 }], edges: [], stats: {} });
  graph.getCourses.mockResolvedValue({ courses: [{ course_id: COURSE, course_code: "CS 101", course_name: "Intro", color: "var(--brand-forest)" }] });
  graph.fetchGamificationMe.mockResolvedValue(null);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const ALL = () => courseArtifactsOf({ made: MADE_ROWS, cards: DECK_CARDS, attempts: ATTEMPTS }, COURSE);

describe("the adapter", () => {
  it("makes one artifact per row, each the session's, under the pane's id", () => {
    const made = ALL().filter((a) => "sessionId" in a && a.sessionId === SESSION);
    expect(made.map((a) => [a.kind, a.id]).sort()).toEqual([
      ["diagram", "made:row-diagram"], ["example", "made:row-example"], ["flashcards", `cards:${TOPIC}`],
      ["practice", "made:row-practice"], ["sheet", "made:row-sheet"], ["trace", "made:row-trace"],
    ]);
    expect(MADE_ROWS.map(artifactIdOf)).toEqual(["made:row-sheet", "made:row-example", "made:row-trace", "made:row-diagram", `cards:${TOPIC}`, "made:row-practice"]);
  });

  it("puts a deck reference on the student's cards on that topic (one deck), titled by the row", () => {
    const decks = ALL().filter((a) => a.kind === "flashcards");
    expect(decks).toHaveLength(1);
    expect(decks[0]).toMatchObject({ id: `cards:${TOPIC}`, title: `${TOPIC} flashcards`, topic: TOPIC, sessionId: SESSION });
    expect((decks[0] as Extract<Artifact, { kind: "flashcards" }>).cards.map((c) => c.id)).toEqual(["fc1", "fc2", "fc3"]);
  });

  it("lists a deck whose cards are not read yet, with none (the list is read again after the make)", () => {
    const [deck] = withDeckRefs([], MADE_ROWS);
    expect(deck).toMatchObject({ kind: "flashcards", id: `cards:${TOPIC}`, cards: [], sessionId: SESSION });
    // the newest reference to a topic names the deck
    const again = { ...MADE_ROWS[4], id: "row-fc2", session_id: "s-later", created_at: "2026-12-06T09:00:00+00:00" };
    expect(withDeckRefs([], [again, MADE_ROWS[4]])[0].sessionId).toBe("s-later");
    // and its row is the one Delete removes
    expect(withDeckRefs([], [again, MADE_ROWS[4]])[0].storedId).toBe("row-fc2");
  });

  it("leaves the deck out while Study is hidden", () => {
    const all = courseArtifactsOf({ made: MADE_ROWS, cards: [], attempts: [], hidden: new Set(["flashcards", "guide"]) }, COURSE);
    expect(all.some((a) => a.kind === "flashcards")).toBe(false);
    // and the practice set while Quiz is hidden
    const noQuiz = courseArtifactsOf({ made: MADE_ROWS, cards: [], attempts: ATTEMPTS, hidden: new Set(["practice", "mistakes"]) }, COURSE);
    expect(noQuiz.some((a) => a.kind === "practice")).toBe(false);
  });

  it("runs the practice set on the concept the row names, with this course's attempts on it", () => {
    const p = practiceRefOf(MADE_ROWS[5], ATTEMPTS);
    expect(p).toMatchObject({ kind: "practice", id: "made:row-practice", title: `Practice: ${TOPIC}`, conceptIds: [NODE], sessionId: SESSION,
      storedId: "row-practice" });
    expect(p.attempts.map((t) => t.quiz_id)).toEqual(["q1"]);
    expect(practiceRefOf({ ...MADE_ROWS[5], content: { concept_ids: [7, ""] } }, []).conceptIds).toEqual([]);
  });
});

describe("in the pane", () => {
  const pane = (openId: string | null) => render(
    <ArtifactPane artifacts={ALL()} openId={openId} setOpenId={vi.fn()} wide={false} setWide={vi.fn()} onClose={vi.fn()}
      sessionId={SESSION} links={LINKS} word={() => ""} />,
  );

  it("lists all six under This session", () => {
    pane(null);
    const mine = within(screen.getByTestId("artifact-group-session")).getAllByRole("button").map((t) => t.dataset.testid);
    expect(mine.sort()).toEqual([
      `artifact-row-cards:${TOPIC}`, "artifact-row-made:row-diagram", "artifact-row-made:row-example",
      "artifact-row-made:row-practice", "artifact-row-made:row-sheet", "artifact-row-made:row-trace",
    ]);
  });

  it("opens the cheat sheet", () => {
    pane("made:row-sheet");
    const sheet = screen.getByTestId("artifact-sheet");
    expect(sheet.textContent).toContain(E2E_TUTOR_ARTIFACTS.sheet.takeaways[0]);
    expect(sheet.textContent).toContain("No base case");
  });

  it("opens the worked example", () => {
    pane("made:row-example");
    expect(screen.getByTestId("artifact-pane").textContent).toContain(E2E_TUTOR_ARTIFACTS.example.problem);
    expect(screen.getByTestId("artifact-example-step-0").textContent).toContain("Base case");
  });

  it("opens the step-through", () => {
    pane("made:row-trace");
    expect(screen.getByTestId("artifact-pane").textContent).toContain("def fact(n):");
    expect(screen.getByTestId("code-tag-1").textContent).toBe("base case");
    fireEvent.click(screen.getByTestId("artifact-trace-step"));
    expect(screen.getByTestId("artifact-pane").textContent).toContain("fact(2) starts.");
  });

  it("opens the diagram", () => {
    pane("made:row-diagram");
    const diagram = screen.getByTestId("artifact-diagram");
    expect(diagram.textContent).toContain("Read by index");
    expect(diagram.textContent).toContain("Linked list");
  });

  it("opens the deck in the real Review", () => {
    pane(`cards:${TOPIC}`);
    expect(within(screen.getByTestId("artifact-flashcards")).getByTestId("real-review").dataset.deck).toBe("fc1,fc2,fc3");
  });

  it("opens the practice set as its record: it is taken in the chat, not run again here", () => {
    pane("made:row-practice");
    const practice = screen.getByTestId("artifact-practice");
    expect(within(practice).queryByTestId("artifact-practice-setup")).toBeNull();
    expect(within(practice).queryByTestId("artifact-practice-start")).toBeNull();
  });
});
