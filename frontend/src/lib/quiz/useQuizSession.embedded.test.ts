// @vitest-environment jsdom
/**
 * `useQuizSession` embedded in another surface (the Tutor's artifacts pane):
 * the same real attempt (generate, answer, submit), a queue walked concept by
 * concept, and no navigation and no stored session — leaving or finishing goes
 * back to the session's start, and the /quiz page's stored quiz is untouched.
 */
import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { GenerateResult, SubmitResult } from "./types";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), back: vi.fn(), prefetch: vi.fn() }) }));

const quizApi = vi.hoisted(() => ({
  fetchQuizConfig: vi.fn(),
  generateQuiz: vi.fn(),
  answerQuestion: vi.fn(),
  submitQuiz: vi.fn(),
  getAttempt: vi.fn(),
  listAttempts: vi.fn(),
  describeConcept: vi.fn(),
}));
vi.mock("./api", () => quizApi);
vi.mock("@/lib/api", async importActual => ({
  ...(await importActual<typeof import("@/lib/api")>()),
  fetchGamificationMe: vi.fn().mockResolvedValue(null),
}));

import { useQuizSession } from "./useQuizSession";
import { resetQuizConfigCache } from "./useQuizConfig";
import { STORAGE_KEY } from "./session";
import type { EntryRequest } from "./source";

const ENTRY: EntryRequest = { scope: "due", queue: ["c1", "c2"], source: { kind: "link", returnTo: "/learn" } };
const START = { intent: "practice" as const, scope: { kind: "due" as const, queue: ["c1", "c2"] }, conceptId: "c1", courseId: "cs" };

const generated = (id: string): GenerateResult => ({
  quiz_id: id,
  questions: [{ id: 1, question: "Q?", options: [{ label: "A", text: "a" }, { label: "B", text: "b" }], difficulty: "medium" }],
  requested_difficulty: "medium", resolved_difficulty: "medium", requested_count: 1, delivered_count: 1,
} as GenerateResult);
const SUBMITTED: SubmitResult = { score: 1, total: 1, mastery_before: 0.2, mastery_after: 0.3, results: [] } as SubmitResult;

beforeEach(() => {
  resetQuizConfigCache();
  window.localStorage.clear();
  window.localStorage.setItem(STORAGE_KEY, "the /quiz page's own quiz");
  window.history.replaceState(null, "", "/learn");
  quizApi.fetchQuizConfig.mockResolvedValue({ num_questions: { min: 1, max: 10, options: [1, 5] }, difficulties: ["medium"], question_types: ["multiple_choice"] });
  quizApi.generateQuiz.mockResolvedValueOnce(generated("attempt-1")).mockResolvedValueOnce(generated("attempt-2"));
  quizApi.answerQuestion.mockResolvedValue({ question_index: 0, question_id: 1, is_correct: true, correct_index: 0, explanation: "", next_question: null, recorded: true });
  quizApi.submitQuiz.mockResolvedValue(SUBMITTED);
});
afterEach(() => vi.clearAllMocks());

const mount = () => renderHook(() => useQuizSession("u1", ENTRY, { embedded: true }));

describe("useQuizSession, embedded", () => {
  it("runs real attempts concept by concept, then Done goes back to its start without navigating", async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START, { count: 1, difficulty: "medium", feedback: "at-end" }));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    expect(quizApi.generateQuiz).toHaveBeenCalledWith(expect.objectContaining({ userId: "u1", conceptNodeId: "c1" }));
    act(() => result.current.actions.select(0));
    await act(async () => { result.current.actions.submitAnswer(); });
    await waitFor(() => expect(result.current.session.phase).toBe("results"));
    expect(quizApi.submitQuiz).toHaveBeenCalledWith("attempt-1", expect.any(Array), expect.any(AbortSignal));

    act(() => result.current.actions.nextInQueue());
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    expect(quizApi.generateQuiz).toHaveBeenLastCalledWith(expect.objectContaining({ conceptNodeId: "c2" }));

    act(() => result.current.actions.requestLeave());
    act(() => result.current.actions.confirmLeave());
    expect(result.current.session.phase).toBe("home");
    expect(push).not.toHaveBeenCalled();
    expect(window.location.pathname).toBe("/learn");
  });

  it("never writes the tab's stored quiz", async () => {
    const { result, unmount } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START, { count: 1, difficulty: "medium", feedback: "at-end" }));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    unmount();
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe("the /quiz page's own quiz");
  });
});
