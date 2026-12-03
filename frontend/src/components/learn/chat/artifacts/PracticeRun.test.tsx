// @vitest-environment jsdom
/**
 * The practice artifact's own surface: the history of earlier attempts (each
 * score, its date, the trend on its concept, the way back into an unfinished
 * one) and the start panel. The run itself is the quiz's screens, stood in for
 * here (their embedded mode is pinned in their own tests).
 */
import React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/components/quiz/question/QuizQuestion", () => ({
  QuizQuestion: ({ session }: { session: { phase: string } }) => <div data-testid="real-question" data-phase={session.phase} />,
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
import { resetQuizConfigCache } from "@/lib/quiz/useQuizConfig";
import { PRACTICE_COPY, PracticeView, dayOf, summaryLine, trendOf } from "./PracticeRun";
import type { Artifact } from "./model";

const QUIZ = "/quiz?course=cs&from=link";
const at = (id: string, node: string, name: string, score: number | null, total = 5, created = "2026-11-20T10:00:00Z"): AttemptSummary => ({
  quiz_id: id, status: score == null ? "in_progress" : "completed", concept_node_id: node, concept_name: name, course_id: "cs",
  score, total: score == null ? null : total, difficulty: "medium", mastery_before: null, mastery_after: null, p_delta: null,
  created_at: created, completed_at: score == null ? null : created,
});
// newest first, as the attempts list is
const HISTORY = [
  at("q5", "n1", "Recursion", null),
  at("q4", "n1", "Recursion", 4),
  at("q3", "n2", "Trees", 2),
  at("q2", "n1", "Recursion", 2),
  at("q1", "n2", "Trees", 2),
];
const practice = (conceptIds: string[], attempts = HISTORY): Of => ({ kind: "practice", id: "practice", title: "Practice", conceptIds, attempts });
type Of = Extract<Artifact, { kind: "practice" }>;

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

describe("the history's readings", () => {
  it("compares each try with the last scored one on the same concept", () => {
    expect(trendOf(HISTORY, 0)).toBeNull(); // unfinished
    expect(trendOf(HISTORY, 1)).toEqual({ dir: "up", text: PRACTICE_COPY.up("2/5") });
    expect(trendOf(HISTORY, 2)).toEqual({ dir: "same", text: PRACTICE_COPY.same });
    expect(trendOf(HISTORY, 3)).toBeNull(); // no earlier try in the list
    expect(trendOf([at("b", "n1", "R", 1), at("a", "n1", "R", 3)], 0)).toEqual({ dir: "down", text: PRACTICE_COPY.down("3/5") });
  });

  it("averages the finished ones and says which way the newer half went", () => {
    // 80, 40 | 40, 40 → 50% overall; newer 60% against 40%
    expect(summaryLine(HISTORY)).toBe(PRACTICE_COPY.average(50, 4) + PRACTICE_COPY.trendUp(60, 40));
    expect(summaryLine([at("a", "n1", "R", null)])).toBe("");
  });

  it("names today and yesterday, and dates the rest", () => {
    const now = new Date(2026, 11, 1, 15);
    expect(dayOf(new Date(2026, 11, 1, 9).toISOString(), now)).toBe("Today");
    expect(dayOf(new Date(2026, 10, 30, 22).toISOString(), now)).toBe("Yesterday");
    expect(dayOf(new Date(2026, 10, 20).toISOString(), now)).not.toMatch(/Today|Yesterday/);
    expect(dayOf(null, now)).toBe("");
  });
});

describe("the course's practice (no plan)", () => {
  it("is the history: a row per attempt with its score, a chart, and the way back into an unfinished one", () => {
    render(<PracticeView a={practice([])} quizHref={QUIZ} />);
    expect(screen.queryByTestId("artifact-practice-run")).toBeNull();
    const earlier = screen.getByTestId("artifact-practice-earlier");
    expect(within(earlier).getByRole("heading", { name: PRACTICE_COPY.earlier })).toBeTruthy();
    const rows = within(earlier).getAllByTestId("artifact-practice-attempt");
    expect(rows).toHaveLength(5);
    expect(rows.map((r) => r.dataset.band)).toEqual(["none", "high", "mid", "mid", "mid"]);
    expect(rows[1].textContent).toContain(PRACTICE_COPY.score(4, 5));
    expect(rows[1].textContent).toContain(PRACTICE_COPY.up("2/5"));
    expect(rows[0].textContent).toContain(PRACTICE_COPY.unfinished);
    expect(within(rows[0]).getByTestId("artifact-practice-finish").getAttribute("href")).toContain("attempt=q5");
    // four finished quizzes, one bar each, oldest first, each named
    const bars = within(screen.getByTestId("artifact-practice-chart")).getAllByRole("img");
    expect(bars.map((b) => b.getAttribute("aria-label")?.split(",")[0])).toEqual(["Trees", "Recursion", "Trees", "Recursion"]);
    expect(bars[3].getAttribute("aria-label")).toContain(PRACTICE_COPY.score(4, 5));
    expect(screen.getByTestId("artifact-practice-open").getAttribute("href")).toBe(QUIZ);
  });

  it("draws no chart for fewer than three finished quizzes, and offers no way into Quiz while it is hidden", () => {
    render(<PracticeView a={practice([], HISTORY.slice(0, 3))} quizHref={null} />);
    expect(screen.queryByTestId("artifact-practice-chart")).toBeNull();
    expect(screen.queryByTestId("artifact-practice-finish")).toBeNull();
    expect(screen.queryByTestId("artifact-practice-open")).toBeNull();
  });
});

describe("a session's practice (a plan)", () => {
  it("offers the plan's concepts with their last score, and gives the run the pane once it starts", async () => {
    render(<PracticeView a={practice(["n1", "n2"])} quizHref={QUIZ} />);
    const setup = screen.getByTestId("artifact-practice-setup");
    expect(within(setup).getByRole("heading", { name: PRACTICE_COPY.planLabel(2) })).toBeTruthy();
    await waitFor(() => expect(setup.textContent).toContain("Recursion"));
    expect(setup.textContent).toContain(PRACTICE_COPY.last(4, 5));
    expect(setup.textContent).toContain(PRACTICE_COPY.last(2, 5));
    expect(screen.getByTestId("artifact-practice-earlier")).toBeTruthy();
    fireEvent.click(within(setup).getByRole("button", { name: PRACTICE_COPY.start }));
    expect(await screen.findByTestId("real-question")).toBeTruthy();
    // the run has the pane to itself: no history, no header link
    expect(screen.queryByTestId("artifact-practice-earlier")).toBeNull();
    expect(screen.queryByTestId("artifact-practice-open")).toBeNull();
  });
});
