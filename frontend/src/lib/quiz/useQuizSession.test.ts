// @vitest-environment jsdom
/**
 * `useQuizSession` is where the machine meets the network. These drive the
 * whole loop through mocked clients: start → answer → answer → submit, the
 * leave-and-resume round trip, the answered-then-unmounted resume, and the two
 * failures whose copy the student actually sees.
 */

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import type { AnswerResult, AttemptDetail, GenerateResult, SubmitResult } from "./types";

const push = vi.fn();
const replace = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, back: vi.fn(), prefetch: vi.fn() }),
}));

/** Where the browser is, as `pathname + search`. `exit` reads
 *  `window.location.pathname` to tell a same-route URL edit from a real
 *  navigation, so the tests put jsdom on the quiz route the way a student is. */
function locationNow(): string {
  return window.location.pathname + window.location.search;
}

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

const gamification = vi.hoisted(() => ({ fetchGamificationMe: vi.fn() }));
vi.mock("@/lib/api", async importActual => {
  const actual = await importActual<typeof import("@/lib/api")>();
  return { ...actual, fetchGamificationMe: gamification.fetchGamificationMe };
});

import { GENERATE_TIMEOUT_MS, useQuizSession } from "./useQuizSession";
import { resetQuizConfigCache } from "./useQuizConfig";
import { STORAGE_KEY, loadSession } from "./session";
import type { EntryRequest } from "./source";

const CONFIG = {
  num_questions: { min: 1, max: 10, options: [3, 5, 10] },
  difficulties: ["easy", "medium", "hard", "adaptive"],
  question_types: ["multiple_choice"],
};

const ENTRY: EntryRequest = {
  concept: "c1",
  source: { kind: "tree", returnTo: "/tree?node=c1", conceptId: "c1" },
};

function question(id: number) {
  return {
    id,
    question: `Q${id}?`,
    options: [
      { label: "A", text: "a" },
      { label: "B", text: "b" },
      { label: "C", text: "c" },
      { label: "D", text: "d" },
    ],
    difficulty: "medium",
  };
}

function generated(n: number): GenerateResult {
  return {
    quiz_id: "attempt-1",
    questions: Array.from({ length: n }, (_, i) => question(i + 1)),
    requested_difficulty: "medium",
    resolved_difficulty: "medium",
    requested_count: n,
    delivered_count: n,
  };
}

function answerResult(index: number): AnswerResult {
  return {
    question_index: index,
    question_id: index + 1,
    is_correct: true,
    correct_index: 1,
    explanation: `because ${index}`,
    next_question: null,
    recorded: true,
  };
}

const SUBMIT_RESULT: SubmitResult = {
  score: 2,
  total: 2,
  mastery_before: 0.25,
  mastery_after: 0.31,
  results: [],
};

function me(total_xp: number, streak: number) {
  return {
    level: 3, next_level: 4, stage: "sprout", total_xp, xp_into_level: 10, xp_for_level: 100,
    level_pct: 10, streak, longest_streak: streak, daily_goal_xp: 50, today_xp: 10,
    earned_count: 1, total_count: 10,
  };
}

const START = {
  intent: "practice" as const,
  scope: { kind: "concept" as const, conceptId: "c1" },
  conceptId: "c1",
  courseId: "course-1",
};

it("submits a written answer through the server grader and completes the attempt", async () => {
  quizApi.generateQuiz.mockResolvedValue({ ...generated(1), questions: [{
    id: 1, type: "numeric", question: "What is half?", difficulty: "easy", options: [],
  }] });
  quizApi.answerQuestion.mockResolvedValue({ ...answerResult(0), correct_index: -1,
    correct_answer: "0.5", answer_text: "1/2" });
  const { result } = mount();
  await waitFor(() => expect(result.current.config).not.toBeNull());
  act(() => result.current.actions.start(START, { count: 1, difficulty: "easy", feedback: "at-end", questionFormat: "numeric" }));
  await waitFor(() => expect(result.current.session.phase).toBe("active"));
  act(() => result.current.actions.write?.("1/2"));
  await act(async () => { result.current.actions.submitAnswer(); });
  await waitFor(() => expect(result.current.session.phase).toBe("results"));
  expect(quizApi.answerQuestion).toHaveBeenCalledWith("attempt-1", {
    questionIndex: 0, questionId: 1, selectedIndex: null, answerText: "1/2",
  });
  expect(result.current.session.items[0].answerText).toBe("1/2");
});

beforeEach(() => {
  resetQuizConfigCache();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/quiz");
  push.mockClear();
  replace.mockClear();
  quizApi.fetchQuizConfig.mockResolvedValue(CONFIG);
  quizApi.generateQuiz.mockResolvedValue(generated(2));
  quizApi.answerQuestion.mockImplementation(
    (_id: string, p: { questionIndex: number }) => Promise.resolve(answerResult(p.questionIndex)),
  );
  quizApi.submitQuiz.mockResolvedValue(SUBMIT_RESULT);
  quizApi.getAttempt.mockResolvedValue({} as AttemptDetail);
  gamification.fetchGamificationMe
    .mockResolvedValueOnce(me(100, 3))
    .mockResolvedValue(me(130, 4));
});

afterEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
});

function mount(entry: EntryRequest = ENTRY) {
  return renderHook(() => useQuizSession("u1", entry));
}

describe("start → answer → answer → submit", () => {
  it("walks the whole loop and lands on results with the XP delta", async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());

    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    expect(quizApi.generateQuiz).toHaveBeenCalledWith({
      userId: "u1",
      conceptNodeId: "c1",
      numQuestions: 5,
      difficulty: "medium",
      // G5: an ordinary start practises nothing, and the client omits the
      // wire key entirely for a null source (see api.test.ts).
      sourceAttemptId: null,
      // W7.8: a quiz is a Practice session unless Exam Twin is chosen.
      sessionMode: "practice",
      // #760: every generation can be cancelled or timed out.
      signal: expect.any(AbortSignal),
    });

    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.cursor).toBe(1));
    expect(quizApi.answerQuestion).toHaveBeenCalledWith("attempt-1", {
      questionIndex: 0,
      selectedIndex: 1,
      questionId: 1,
    });

    act(() => result.current.actions.select(2));
    await act(async () => {
      result.current.actions.submitAnswer();
    });

    await waitFor(() => expect(result.current.session.phase).toBe("results"));
    expect(quizApi.submitQuiz).toHaveBeenCalledWith("attempt-1", [
      { question_id: 1, selected_label: "B" },
      { question_id: 2, selected_label: "C" },
    ], expect.any(AbortSignal));
    expect(result.current.session.result).toEqual(SUBMIT_RESULT);
    expect(result.current.session.xp).toEqual({ before: 100, after: 130, streak: 4 });
    // The stored record is cleared once the attempt is scored.
    expect(loadSession()).toBeNull();
  });

  it("omits the XP line when a gamification read failed (R-9 — never invented)", async () => {
    gamification.fetchGamificationMe.mockReset();
    gamification.fetchGamificationMe.mockRejectedValue(new Error("down"));

    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    quizApi.generateQuiz.mockResolvedValue(generated(1));

    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });

    await waitFor(() => expect(result.current.session.phase).toBe("results"));
    expect(result.current.session.xp).toBeNull();
  });

  it("retries a dropped answer exactly once, and never a rejected one", async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    quizApi.answerQuestion
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce(answerResult(0));

    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.cursor).toBe(1));
    expect(quizApi.answerQuestion).toHaveBeenCalledTimes(2);

    quizApi.answerQuestion.mockReset();
    quizApi.answerQuestion.mockRejectedValue(
      new ApiError("bad", 400, { code: "QUIZ_QUESTION_INVALID" }),
    );
    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.phase).toBe("error"));
    expect(quizApi.answerQuestion).toHaveBeenCalledTimes(1);
    expect(result.current.session.error?.message).toBe(
      "That answer didn't line up with the question. Reload and try again.",
    );
  });
});

describe("practise the ones you missed (G5)", () => {
  /** Run one attempt to completion so the results screen's action is live. */
  async function toResults() {
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    quizApi.generateQuiz.mockResolvedValue(generated(1));
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.phase).toBe("results"));
    return result;
  }

  it("asks the server to re-serve the misses from the attempt just finished", async () => {
    const result = await toResults();
    quizApi.generateQuiz.mockClear();
    quizApi.generateQuiz.mockResolvedValue({
      ...generated(1),
      quiz_id: "attempt-2",
      source: { attempt_id: "attempt-1", reserved_count: 1, regenerated_count: 0 },
    });

    act(() => result.current.actions.practiseMissed());
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    expect(quizApi.generateQuiz).toHaveBeenCalledWith(
      expect.objectContaining({ conceptNodeId: "c1", sourceAttemptId: "attempt-1" }),
    );
    expect(result.current.session.reserved).toEqual({
      reservedCount: 1,
      regeneratedCount: 0,
    });
  });

  it("records a fallback that re-served nothing, so the label stays honest", async () => {
    const result = await toResults();
    quizApi.generateQuiz.mockResolvedValue({
      ...generated(1),
      quiz_id: "attempt-2",
      source: { attempt_id: "attempt-1", reserved_count: 0, regenerated_count: 1 },
    });

    act(() => result.current.actions.practiseMissed());
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    expect(result.current.session.reserved).toEqual({
      reservedCount: 0,
      regeneratedCount: 1,
    });
  });

  it("keeps practising the same attempt when Try again retries a failed generate", async () => {
    const result = await toResults();
    quizApi.generateQuiz.mockRejectedValueOnce(new TypeError("Failed to fetch"));

    act(() => result.current.actions.practiseMissed());
    await waitFor(() => expect(result.current.session.phase).toBe("error"));

    // `START` clears `sourceAttemptId` by design (a fresh quiz practises
    // nothing), so unless the retry restates it, "Try again" quietly turns
    // "the ones you missed" into an ordinary generation — and the honest
    // label would then be honest about the wrong quiz.
    quizApi.generateQuiz.mockClear();
    quizApi.generateQuiz.mockResolvedValue({
      ...generated(1),
      quiz_id: "attempt-2",
      source: { attempt_id: "attempt-1", reserved_count: 1, regenerated_count: 0 },
    });
    act(() => result.current.actions.retry());
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    expect(quizApi.generateQuiz).toHaveBeenCalledWith(
      expect.objectContaining({ sourceAttemptId: "attempt-1" }),
    );
    expect(result.current.session.scope.kind).toBe("missed");
    expect(result.current.session.reserved).toEqual({
      reservedCount: 1,
      regeneratedCount: 0,
    });
  });
});

/**
 * The two defects the Chapter-1 lane found, ridden in as `test.fixme` in
 * `e2e/quiz-journeys.spec.ts`. Both are unit-reproducible; these are the guards
 * that keep them fixed once those journeys are un-fixme'd.
 */
describe("#537 browser-lane regressions", () => {
  const DASHBOARD: EntryRequest = {
    source: { kind: "dashboard", returnTo: "/dashboard" },
  };

  it("quiz home no longer deletes the paused attempt it is about to offer", async () => {
    // Leave a quiz mid-flight, from the DASHBOARD — a tree origin is
    // indistinguishable from the `returnToSource` fallback, which is what
    // masked this in the green leave-and-return journey.
    const first = mount(DASHBOARD);
    await waitFor(() => expect(first.result.current.config).not.toBeNull());
    act(() =>
      first.result.current.actions.setConfig({
        count: 5, difficulty: "medium", feedback: "as-you-go",
      }),
    );
    act(() => first.result.current.actions.start(START));
    await waitFor(() => expect(first.result.current.session.phase).toBe("active"));
    act(() => first.result.current.actions.select(1));
    await act(async () => {
      first.result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(first.result.current.session.phase).toBe("answered"));
    act(() => first.result.current.actions.requestLeave());
    act(() => first.result.current.actions.confirmLeave());
    expect(first.result.current.session.phase).toBe("paused");

    const parked = loadSession();
    expect(parked?.items[0].verdict).not.toBeNull();
    expect(parked?.source.kind).toBe("dashboard");
    first.unmount();

    // Now mount quiz home the way a student reaches it: no deep link. Its
    // config effect fires `SET_CONFIG` as soon as `/api/quiz/config` resolves,
    // and every accepted event is persisted. That used to wipe the record.
    const second = mount({ source: { kind: "nav" } });
    await waitFor(() => expect(second.result.current.config).not.toBeNull());
    await waitFor(() =>
      expect(second.result.current.session.config.count).toBe(5));
    expect(loadSession()).toEqual(parked);

    // …so Resume gets the verdicts and the origin back.
    quizApi.getAttempt.mockResolvedValue({
      quiz_id: "attempt-1", status: "in_progress", resumable: true, difficulty: "medium",
      concept_node_id: "c1", questions: [question(1), question(2)],
      responses: [
        { question_index: 0, selected_index: 1, is_correct: true, answered_at: "2026-08-22T10:00:00Z" },
      ],
      score: null, total: null, created_at: "2026-08-22T09:00:00Z",
    } satisfies AttemptDetail);

    await act(async () => {
      second.result.current.actions.resume("attempt-1");
    });
    await waitFor(() => expect(second.result.current.session.phase).toBe("active"));
    expect(second.result.current.session.items[0].verdict).toEqual({
      isCorrect: true, correctIndex: 1, explanation: "because 0",
    });
    expect(second.result.current.session.source.kind).toBe("dashboard");
    expect(second.result.current.session.cursor).toBe(1);
  });

  it("a resume that fails leaves the paused record it was trying to open intact", async () => {
    // The same loss as above, reached through the other door. `error` is a
    // persisted phase, so a resume that cannot be verified used to write its
    // own attempt-less session over the paused record — and the verdicts, the
    // scope and the origin only exist there.
    const first = mount(DASHBOARD);
    await waitFor(() => expect(first.result.current.config).not.toBeNull());
    act(() => first.result.current.actions.start(START));
    await waitFor(() => expect(first.result.current.session.phase).toBe("active"));
    act(() => first.result.current.actions.select(1));
    await act(async () => {
      first.result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(first.result.current.session.cursor).toBe(1));
    act(() => first.result.current.actions.requestLeave());
    act(() => first.result.current.actions.confirmLeave());
    const parked = loadSession();
    expect(parked?.attemptId).toBe("attempt-1");
    expect(parked?.items[0].verdict).not.toBeNull();
    first.unmount();

    // The verification call never answers — a dropped connection, a 401 after a
    // token refresh, a 5xx.
    quizApi.getAttempt.mockRejectedValue(new TypeError("Failed to fetch"));
    const second = mount({ attempt: "attempt-1", source: { kind: "quiz" } });
    await waitFor(() => expect(second.result.current.session.phase).toBe("error"));
    expect(second.result.current.session.attemptId).toBeNull();
    expect(loadSession()).toEqual(parked);

    // Still true after the failed screen goes away — the unmount flush persists
    // whatever the hook last held, which is the attempt-less error session.
    second.unmount();
    expect(loadSession()).toEqual(parked);
  });

  it("a fresh quiz that fails to generate leaves the paused record intact", async () => {
    const first = mount(DASHBOARD);
    await waitFor(() => expect(first.result.current.config).not.toBeNull());
    act(() => first.result.current.actions.start(START));
    await waitFor(() => expect(first.result.current.session.phase).toBe("active"));
    act(() => first.result.current.actions.select(1));
    await act(async () => {
      first.result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(first.result.current.session.cursor).toBe(1));
    act(() => first.result.current.actions.requestLeave());
    act(() => first.result.current.actions.confirmLeave());
    const parked = loadSession();
    expect(parked?.attemptId).toBe("attempt-1");
    first.unmount();

    // A different quiz, started from home while the old one is still parked.
    // `generating` is persisted too, and this one never gets an attempt id.
    quizApi.generateQuiz.mockRejectedValue(
      new ApiError("timeout", 502, { code: "QUIZ_GENERATION_TIMEOUT" }),
    );
    const second = mount({ source: { kind: "nav" } });
    await waitFor(() => expect(second.result.current.config).not.toBeNull());
    act(() => second.result.current.actions.start(START));
    await waitFor(() => expect(second.result.current.session.phase).toBe("error"));
    expect(loadSession()).toEqual(parked);
  });

  it("Done drops the deep link instead of leaving home pinned to it", async () => {
    window.history.replaceState(null, "", "/quiz?concept=c1&from=link");
    quizApi.generateQuiz.mockResolvedValue(generated(1));
    const { result } = mount({
      concept: "c1",
      source: { kind: "link", conceptId: "c1" },
    });
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.phase).toBe("results"));

    expect(locationNow()).toBe("/quiz?concept=c1&from=link");
    act(() => result.current.actions.exit("/quiz"));

    // Neither `push` nor `replace` moves the address bar for a query-only change
    // on the route the app is already on — the lane measured both leaving the
    // URL at `/quiz?concept=…`. The URL edit goes through the History API.
    expect(locationNow()).toBe("/quiz");
    expect(push).not.toHaveBeenCalled();
    expect(replace).not.toHaveBeenCalled();

    // And the session stops pointing at the concept that was just finished, so
    // nothing that prefers the session over the proposal stays pinned to it.
    expect(result.current.session.phase).toBe("home");
    expect(result.current.session.conceptId).toBe("");
    expect(result.current.session.scope).toEqual({ kind: "concept", conceptId: "" });
    expect(result.current.session.result).toBeNull();
  });

  it("still pushes for an exit that really changes route", async () => {
    quizApi.generateQuiz.mockResolvedValue(generated(1));
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.phase).toBe("results"));

    // No target: "Back to your tree" resolves through `returnToSource`, which
    // needs the conceptId EXIT clears — so it has to be read before the reset.
    act(() => result.current.actions.exit());
    expect(push).toHaveBeenCalledWith("/dashboard?node=c1");
    expect(replace).not.toHaveBeenCalled();
    // …and the History API is not used to fake a cross-route move.
    expect(locationNow()).toBe("/quiz");
  });
});

describe("a double-pressed Submit only answers once", () => {
  it("fires exactly one /answer for the item while the first is in flight", async () => {
    // The phase stays `active` for the whole round trip, so neither
    // canSubmitAnswer nor a `phase !== "active"` disabled check rules the second
    // press out — only the hook's in-flight guard does.
    let release: (value: AnswerResult) => void = () => {};
    quizApi.answerQuestion.mockImplementationOnce(
      () => new Promise<AnswerResult>(resolve => {
        release = resolve;
      }),
    );

    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    act(() => result.current.actions.select(1));
    act(() => {
      result.current.actions.submitAnswer();
      result.current.actions.submitAnswer();
      result.current.actions.submitAnswer();
    });
    expect(quizApi.answerQuestion).toHaveBeenCalledTimes(1);

    await act(async () => {
      release(answerResult(0));
    });
    await waitFor(() => expect(result.current.session.cursor).toBe(1));
    expect(quizApi.answerQuestion).toHaveBeenCalledTimes(1);

    // The guard is per item, not a one-shot latch: the next question submits.
    act(() => result.current.actions.select(2));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    expect(quizApi.answerQuestion).toHaveBeenCalledTimes(2);
  });

  it("releases the guard after a failure, so retrying is possible", async () => {
    quizApi.answerQuestion.mockRejectedValueOnce(
      new ApiError("bad", 400, { code: "QUIZ_QUESTION_INVALID" }),
    );

    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.phase).toBe("error"));

    await act(async () => {
      result.current.actions.retry();
    });
    await waitFor(() => expect(result.current.session.cursor).toBe(1));
    expect(quizApi.answerQuestion).toHaveBeenCalledTimes(2);
  });
});

describe("stated confidence (learning-loop spec §13 A132)", () => {
  it("choosing makes no request, persists, and rides the next /answer; a skip sends none", async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    const calls = () => quizApi.answerQuestion.mock.calls.length + quizApi.submitQuiz.mock.calls.length;
    const before = calls();

    act(() => result.current.actions.setConfidence?.("guessing"));
    act(() => result.current.actions.setConfidence?.("sure"));
    expect(calls()).toBe(before);
    expect(result.current.session.items[0].confidence).toBe("sure");
    // in the quiz's session storage, so a leave or a closed tab keeps it
    expect(loadSession()?.items[0].confidence).toBe("sure");

    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.cursor).toBe(1));
    expect(quizApi.answerQuestion).toHaveBeenLastCalledWith("attempt-1", {
      questionIndex: 0,
      selectedIndex: 1,
      questionId: 1,
      confidence: "sure",
    });

    // Question 2: chosen, then taken back — nothing is sent for it.
    act(() => result.current.actions.setConfidence?.("fairly_sure"));
    act(() => result.current.actions.setConfidence?.(null));
    act(() => result.current.actions.select(2));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.phase).toBe("results"));
    expect(quizApi.answerQuestion).toHaveBeenLastCalledWith("attempt-1", {
      questionIndex: 1,
      selectedIndex: 2,
      questionId: 2,
    });
  });

  it("Submit never waits on it, and a choice made while the answer is in flight is refused", async () => {
    let release: (value: AnswerResult) => void = () => {};
    quizApi.answerQuestion.mockImplementationOnce(
      () => new Promise<AnswerResult>(resolve => {
        release = resolve;
      }),
    );
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    act(() => result.current.actions.setConfidence?.("guessing"));
    act(() => result.current.actions.select(1));
    act(() => result.current.actions.submitAnswer());
    expect(quizApi.answerQuestion).toHaveBeenCalledWith("attempt-1", expect.objectContaining({
      confidence: "guessing",
    }));
    // The request already carries "guessing"; the session must keep saying so.
    act(() => result.current.actions.setConfidence?.("sure"));
    expect(result.current.session.items[0].confidence).toBe("guessing");

    await act(async () => {
      release(answerResult(0));
    });
    await waitFor(() => expect(result.current.session.cursor).toBe(1));
    expect(result.current.session.items[0].confidence).toBe("guessing");
  });

  it("a level chosen before leaving comes back with the resumed question", async () => {
    const { result, unmount } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    act(() => result.current.actions.setConfidence?.("sure"));
    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.cursor).toBe(1));
    // Question 2: a level chosen, not yet answered, then the tab goes away.
    act(() => result.current.actions.setConfidence?.("guessing"));
    unmount();

    quizApi.getAttempt.mockResolvedValue({
      quiz_id: "attempt-1",
      status: "in_progress",
      resumable: true,
      difficulty: "medium",
      concept_node_id: "c1",
      questions: [question(1), question(2)],
      responses: [
        {
          question_index: 0, selected_index: 1, is_correct: true, confidence: "sure",
          answered_at: "2026-11-08T10:00:00Z",
        },
      ],
      score: null,
      total: null,
      created_at: "2026-11-08T09:00:00Z",
    } satisfies AttemptDetail);
    const second = mount({ attempt: "attempt-1", source: { kind: "nav" } });
    await waitFor(() => expect(second.result.current.session.phase).toBe("active"));
    expect(second.result.current.session.cursor).toBe(1);
    expect(second.result.current.session.items.map(i => i.confidence)).toEqual(["sure", "guessing"]);
  });
});

describe('the "sapling:graph-changed" announcement', () => {
  it("fires exactly once per submit, carrying the mastery move", async () => {
    const seen: CustomEvent[] = [];
    const listener = (e: Event) => seen.push(e as CustomEvent);
    window.addEventListener("sapling:graph-changed", listener);

    try {
      quizApi.generateQuiz.mockResolvedValue(generated(1));
      const { result } = mount();
      await waitFor(() => expect(result.current.config).not.toBeNull());
      act(() => result.current.actions.start(START));
      await waitFor(() => expect(result.current.session.phase).toBe("active"));

      act(() => result.current.actions.select(1));
      await act(async () => {
        result.current.actions.submitAnswer();
      });
      await waitFor(() => expect(result.current.session.phase).toBe("results"));

      expect(seen).toHaveLength(1);
      expect(seen[0].detail).toEqual({
        conceptId: "c1",
        masteryBefore: 0.25,
        masteryAfter: 0.31,
      });
    } finally {
      window.removeEventListener("sapling:graph-changed", listener);
    }
  });

  it("stays silent when the submit failed", async () => {
    const seen: Event[] = [];
    const listener = (e: Event) => seen.push(e);
    window.addEventListener("sapling:graph-changed", listener);

    try {
      quizApi.generateQuiz.mockResolvedValue(generated(1));
      quizApi.submitQuiz.mockRejectedValue(
        new ApiError("done", 409, { code: "QUIZ_ATTEMPT_ALREADY_COMPLETED" }),
      );
      const { result } = mount();
      await waitFor(() => expect(result.current.config).not.toBeNull());
      act(() => result.current.actions.start(START));
      await waitFor(() => expect(result.current.session.phase).toBe("active"));

      act(() => result.current.actions.select(1));
      await act(async () => {
        result.current.actions.submitAnswer();
      });
      await waitFor(() => expect(result.current.session.phase).toBe("error"));

      expect(seen).toHaveLength(0);
    } finally {
      window.removeEventListener("sapling:graph-changed", listener);
    }
  });
});

describe("leave and resume", () => {
  it("parks the session, navigates back to the source, and picks it up again", async () => {
    const { result, unmount } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.cursor).toBe(1));

    act(() => result.current.actions.requestLeave());
    expect(result.current.session.phase).toBe("confirm-leave");
    act(() => result.current.actions.confirmLeave());

    expect(result.current.session.phase).toBe("paused");
    // A different route, so still a router navigation.
    expect(push).toHaveBeenCalledWith("/dashboard?node=c1");
    expect(loadSession()?.attemptId).toBe("attempt-1");
    unmount();

    // A fresh mount, arriving via the resume strip.
    quizApi.getAttempt.mockResolvedValue({
      quiz_id: "attempt-1",
      status: "in_progress",
      resumable: true,
      difficulty: "medium",
      concept_node_id: "c1",
      questions: [question(1), question(2)],
      responses: [
        { question_index: 0, selected_index: 1, is_correct: true, answered_at: "2026-08-22T10:00:00Z" },
      ],
      score: null,
      total: null,
      created_at: "2026-08-22T09:00:00Z",
    } satisfies AttemptDetail);

    const second = mount({ attempt: "attempt-1", source: { kind: "quiz" } });
    await waitFor(() => expect(second.result.current.session.phase).toBe("active"));
    expect(second.result.current.session.cursor).toBe(1);
    expect(second.result.current.session.attemptId).toBe("attempt-1");
    // The origin survives the round trip — it only exists in the stored record.
    expect(second.result.current.session.source).toEqual(ENTRY.source);
  });

  it("resumes an answered-then-unmounted quiz that never reached the leave dialog", async () => {
    const { result, unmount } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    act(() => result.current.actions.select(3));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.cursor).toBe(1));

    // No leave dialog, no CONFIRM_LEAVE — the tab simply goes away.
    unmount();
    const stored = loadSession();
    expect(stored?.attemptId).toBe("attempt-1");
    expect(stored?.items[0].selectedIndex).toBe(3);

    quizApi.getAttempt.mockResolvedValue({
      quiz_id: "attempt-1",
      status: "in_progress",
      resumable: true,
      difficulty: "medium",
      concept_node_id: "c1",
      questions: [question(1), question(2)],
      responses: [
        { question_index: 0, selected_index: 3, is_correct: true, answered_at: "2026-08-22T10:00:00Z" },
      ],
      score: null,
      total: null,
      created_at: "2026-08-22T09:00:00Z",
    } satisfies AttemptDetail);

    const second = mount({ attempt: "attempt-1", source: { kind: "nav" } });
    await waitFor(() => expect(second.result.current.session.phase).toBe("active"));
    expect(second.result.current.session.cursor).toBe(1);
    expect(second.result.current.session.items[0].selectedIndex).toBe(3);
    expect(second.result.current.session.source.kind).toBe("tree");
  });

  it("explains a closed attempt instead of silently doing nothing", async () => {
    // Reachable two ways since G4: the 24h sweep, and a Discard on another
    // device while this one still has the resume strip up.
    quizApi.getAttempt.mockRejectedValue(
      new ApiError("gone", 409, { code: "QUIZ_ATTEMPT_ABANDONED" }),
    );
    const { result } = mount({ attempt: "attempt-9", source: { kind: "quiz" } });
    await waitFor(() => expect(result.current.session.phase).toBe("error"));
    expect(result.current.session.error?.message).toBe(
      "That quiz was discarded or expired. Start a fresh one.",
    );
    act(() => result.current.actions.dismissError());
    expect(result.current.session.phase).toBe("home");
  });
});

describe("failures the student reads", () => {
  it("maps a generate timeout to its own copy, not a generic 502", async () => {
    quizApi.generateQuiz.mockRejectedValue(
      new ApiError("timeout", 502, { code: "QUIZ_GENERATION_TIMEOUT" }),
    );
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());

    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("error"));
    expect(result.current.session.error).toEqual({
      code: "QUIZ_GENERATION_TIMEOUT",
      message: "Writing this quiz took too long. Try again — it usually works the second time.",
      retryable: true,
    });

    act(() => result.current.actions.dismissError());
    expect(result.current.session.phase).toBe("home");
  });

  it("interpolates Retry-After into the rate-limit copy", async () => {
    quizApi.generateQuiz.mockRejectedValue(
      new ApiError("slow", 429, { code: "QUIZ_RATE_LIMITED", retryAfterSec: 12 }),
    );
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("error"));
    expect(result.current.session.error?.message).toBe(
      "You're quizzing fast — give it 12 seconds and try again.",
    );
  });

  it("shows the 409 copy when the attempt was already scored, and retries the submit", async () => {
    quizApi.generateQuiz.mockResolvedValue(generated(1));
    quizApi.submitQuiz.mockRejectedValueOnce(
      new ApiError("done", 409, { code: "QUIZ_ATTEMPT_ALREADY_COMPLETED" }),
    );

    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });

    await waitFor(() => expect(result.current.session.phase).toBe("error"));
    expect(result.current.session.error?.message).toBe(
      "This quiz was already scored. Your results are on your tree.",
    );

    // Retry goes back through the submit path, not back to home.
    quizApi.submitQuiz.mockResolvedValue(SUBMIT_RESULT);
    await act(async () => {
      result.current.actions.retry();
    });
    await waitFor(() => expect(result.current.session.phase).toBe("results"));
  });
});

describe("exits and persistence", () => {
  it("refuses to exit a live quiz", async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    act(() => result.current.actions.exit());
    expect(push).not.toHaveBeenCalled();
    expect(result.current.session.phase).toBe("active");
  });

  it("clears the stored session on exit", async () => {
    quizApi.generateQuiz.mockResolvedValue(generated(1));
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.phase).toBe("results"));

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(result.current.session));
    window.history.replaceState(null, "", "/quiz?concept=c1");
    act(() => result.current.actions.exit("/quiz"));
    // Same route: a URL edit, not a navigation — see the Done block below.
    expect(locationNow()).toBe("/quiz");
    expect(loadSession()).toBeNull();
  });

  it("persists an Adjust-dialog choice to prefs", async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() =>
      result.current.actions.setConfig({ count: 10, difficulty: "hard", feedback: "as-you-go" }),
    );
    expect(result.current.session.config).toEqual({
      count: 10,
      difficulty: "hard",
      feedback: "as-you-go",
    });
    const { loadPrefs } = await import("./prefs");
    // W7.8: the stored prefs carry the session mode, Practice by default.
    expect(loadPrefs()).toEqual({ count: 10, difficulty: "hard", feedback: "as-you-go", sessionMode: "practice" });
  });

  it("holds on the verdict in as-you-go mode instead of advancing", async () => {
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() =>
      result.current.actions.setConfig({ count: 5, difficulty: "medium", feedback: "as-you-go" }),
    );
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    act(() => result.current.actions.select(1));
    await act(async () => {
      result.current.actions.submitAnswer();
    });
    await waitFor(() => expect(result.current.session.phase).toBe("answered"));
    expect(result.current.session.cursor).toBe(0);
    expect(result.current.session.items[0].verdict?.explanation).toBe("because 0");
    expect(quizApi.submitQuiz).not.toHaveBeenCalled();

    act(() => result.current.actions.next());
    expect(result.current.session.phase).toBe("active");
    expect(result.current.session.cursor).toBe(1);
  });
});

describe("#760 — pending requests: per-request tracking, cancel, timeout", () => {
  /** A promise the test settles by hand. */
  function deferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (err: unknown) => void;
    const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
    return { promise, resolve, reject };
  }

  /** Rejects on its signal's abort, the way `fetch` does. */
  function abortable<T>(signal: AbortSignal | undefined) {
    const d = deferred<T>();
    signal?.addEventListener("abort", () => d.reject(new DOMException("aborted", "AbortError")));
    return d.promise;
  }

  it("cancels a hung generation: aborts it, goes home, and ignores a late reply", async () => {
    const gen = deferred<GenerateResult>();
    let signal: AbortSignal | undefined;
    quizApi.generateQuiz.mockImplementation((p: { signal?: AbortSignal }) => {
      signal = p.signal;
      return gen.promise; // ignores the abort: the late-reply case
    });
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    expect(result.current.session.phase).toBe("generating");
    expect(result.current.pending).toBe(true);

    act(() => result.current.actions.cancel());
    expect(signal?.aborted).toBe(true);
    expect(result.current.session.phase).toBe("home");
    expect(result.current.pending).toBe(false);

    await act(async () => { gen.resolve(generated(2)); });
    expect(result.current.session.phase).toBe("home");
  });

  it("lets the student exit a generation in flight", async () => {
    let signal: AbortSignal | undefined;
    quizApi.generateQuiz.mockImplementation((p: { signal?: AbortSignal }) => {
      signal = p.signal;
      return new Promise(() => {});
    });
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    act(() => result.current.actions.exit("/dashboard"));
    expect(signal?.aborted).toBe(true);
    expect(push).toHaveBeenCalledWith("/dashboard");
    expect(result.current.session.phase).toBe("home");
  });

  it("times out a generation that never answers, with a retryable error", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      quizApi.generateQuiz.mockImplementation((p: { signal?: AbortSignal }) =>
        abortable<GenerateResult>(p.signal),
      );
      const { result } = mount();
      await waitFor(() => expect(result.current.config).not.toBeNull());
      act(() => result.current.actions.start(START));
      expect(result.current.session.phase).toBe("generating");

      await act(async () => { vi.advanceTimersByTime(GENERATE_TIMEOUT_MS + 1); });
      await waitFor(() => expect(result.current.session.phase).toBe("error"));
      expect(result.current.session.error?.code).toBe("QUIZ_GENERATION_TIMEOUT");
      expect(result.current.session.error?.retryable).toBe(true);
      expect(result.current.pending).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("cancels a hung submit back onto the final verdict, and See results submits again", async () => {
    quizApi.generateQuiz.mockResolvedValue(generated(1));
    let signal: AbortSignal | undefined;
    quizApi.submitQuiz.mockImplementationOnce(
      (_id: string, _answers: unknown, s?: AbortSignal) => {
        signal = s;
        return abortable<SubmitResult>(s);
      },
    );
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());
    act(() => result.current.actions.start(START));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    act(() => result.current.actions.select(1));
    act(() => { result.current.actions.submitAnswer(); });
    await waitFor(() => expect(result.current.session.phase).toBe("submitting"));
    expect(result.current.pending).toBe(true);

    await act(async () => { result.current.actions.cancel(); });
    expect(signal?.aborted).toBe(true);
    expect(result.current.session.phase).toBe("answered");
    // The aborted chain must not surface its AbortError as a submit failure.
    expect(result.current.session.error).toBeNull();
    await waitFor(() => expect(result.current.pending).toBe(false));

    act(() => result.current.actions.next());
    await waitFor(() => expect(result.current.session.phase).toBe("results"));
    expect(quizApi.submitQuiz).toHaveBeenCalledTimes(2);
  });

  it("one call finishing does not clear pending while another is still in flight", async () => {
    const resume = deferred<AttemptDetail>();
    quizApi.getAttempt.mockReturnValue(resume.promise);
    const gen = deferred<GenerateResult>();
    quizApi.generateQuiz.mockReturnValue(gen.promise);
    const { result } = mount();
    await waitFor(() => expect(result.current.config).not.toBeNull());

    act(() => result.current.actions.resume("attempt-0"));
    act(() => result.current.actions.start(START));
    expect(result.current.pending).toBe(true);

    // The resume settles first (as not resumable). Under the old shared boolean
    // its `finally` cleared `pending` with the generation still running.
    await act(async () => { resume.resolve({ resumable: false } as AttemptDetail); });
    expect(result.current.pending).toBe(true);
    // …and its FAILED never replaced the generation on screen.
    expect(result.current.session.phase).toBe("generating");

    await act(async () => { gen.resolve(generated(2)); });
    await waitFor(() => expect(result.current.session.phase).toBe("active"));
    expect(result.current.pending).toBe(false);
  });
});

describe("one quiz over several concepts", () => {
  const CIRCLED: EntryRequest = {
    concepts: ["c2", "c1", "c3"],
    source: { kind: "dashboard", returnTo: "/dashboard/graph" },
  };
  const START_CIRCLED = {
    intent: "practice" as const,
    scope: { kind: "concepts" as const, conceptIds: ["c2", "c1", "c3"] },
    conceptId: "c2",
    courseId: null,
  };

  it("asks for every concept in one generate", async () => {
    const { result } = mount(CIRCLED);
    await waitFor(() => expect(result.current.config).not.toBeNull());
    expect(result.current.session.scope).toEqual(START_CIRCLED.scope);

    act(() => result.current.actions.start(START_CIRCLED));
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    expect(quizApi.generateQuiz).toHaveBeenCalledTimes(1);
    expect(quizApi.generateQuiz).toHaveBeenCalledWith(
      expect.objectContaining({ conceptNodeId: "c2", conceptNodeIds: ["c2", "c1", "c3"] }),
    );
  });

  it("asks for the same concepts again when a failed generation is retried", async () => {
    quizApi.generateQuiz.mockRejectedValueOnce(new Error("down"));
    const { result } = mount(CIRCLED);
    await waitFor(() => expect(result.current.config).not.toBeNull());

    act(() => result.current.actions.start(START_CIRCLED));
    await waitFor(() => expect(result.current.session.phase).toBe("error"));
    act(() => result.current.actions.retry());
    await waitFor(() => expect(result.current.session.phase).toBe("active"));

    expect(quizApi.generateQuiz).toHaveBeenLastCalledWith(
      expect.objectContaining({ conceptNodeId: "c2", conceptNodeIds: ["c2", "c1", "c3"] }),
    );
  });
});
