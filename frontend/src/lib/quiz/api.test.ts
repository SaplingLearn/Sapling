import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  abandonAttempt,
  answerQuestion,
  describeConcept,
  fetchQuizConfig,
  generateQuiz,
  getAttempt,
  getQuizPlan,
  listAttempts,
  submitQuiz,
} from "./api";

const realFetch = globalThis.fetch;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function fetchMock(): ReturnType<typeof vi.fn> {
  return globalThis.fetch as unknown as ReturnType<typeof vi.fn>;
}

function lastCall(): [string, RequestInit] {
  const calls = fetchMock().mock.calls;
  return calls[calls.length - 1] as [string, RequestInit];
}

beforeEach(() => {
  globalThis.fetch = vi.fn() as unknown as typeof fetch;
  fetchMock().mockResolvedValue(jsonResponse({}));
});

afterEach(() => {
  globalThis.fetch = realFetch;
  vi.restoreAllMocks();
});

describe("fetchQuizConfig", () => {
  it("GETs the unauthenticated config route", async () => {
    fetchMock().mockResolvedValue(
      jsonResponse({
        num_questions: { min: 1, max: 10, options: [3, 5, 10] },
        difficulties: ["easy", "medium", "hard", "adaptive"],
        question_types: ["multiple_choice"],
      }),
    );
    const config = await fetchQuizConfig();
    expect(lastCall()[0]).toBe("/api/quiz/config");
    expect(config.num_questions.options).toEqual([3, 5, 10]);
  });
});

describe("generateQuiz", () => {
  it("always sends include_answer_key: false (R-2 — the server grades)", async () => {
    await generateQuiz({
      userId: "u1",
      conceptNodeId: "c1",
      numQuestions: 5,
      difficulty: "medium",
    });
    const [url, init] = lastCall();
    expect(url).toBe("/api/quiz/generate");
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body as string)).toEqual({
      user_id: "u1",
      concept_node_id: "c1",
      num_questions: 5,
      difficulty: "medium",
      include_answer_key: false,
    });
  });

  it("sends several concepts as concept_node_ids, in place of concept_node_id", async () => {
    await generateQuiz({
      userId: "u1",
      conceptNodeId: "c1",
      conceptNodeIds: ["c1", "c2", "c3"],
      numQuestions: 6,
      difficulty: "medium",
    });
    // The route refuses a body that names both.
    expect(JSON.parse(lastCall()[1].body as string)).toEqual({
      user_id: "u1",
      concept_node_ids: ["c1", "c2", "c3"],
      num_questions: 6,
      difficulty: "medium",
      include_answer_key: false,
    });
  });

  it.each([[undefined], [null], [[]], [["c1"]]])(
    "sends a single concept exactly as before when the list is %j",
    async conceptNodeIds => {
      await generateQuiz({ userId: "u1", conceptNodeId: "c1", conceptNodeIds, numQuestions: 5, difficulty: "medium" });
      expect(JSON.parse(lastCall()[1].body as string)).toEqual({
        user_id: "u1",
        concept_node_id: "c1",
        num_questions: 5,
        difficulty: "medium",
        include_answer_key: false,
      });
    },
  );

  it("names the source attempt when practising the ones you missed (G5)", async () => {
    await generateQuiz({
      userId: "u1",
      conceptNodeId: "c1",
      numQuestions: 2,
      difficulty: "medium",
      sourceAttemptId: "attempt-9",
    });
    expect(JSON.parse(lastCall()[1].body as string)).toEqual({
      user_id: "u1",
      concept_node_id: "c1",
      num_questions: 2,
      difficulty: "medium",
      include_answer_key: false,
      source_attempt_id: "attempt-9",
    });
  });

  it("asks for the named concept only when the set was asked for by name", async () => {
    await generateQuiz({ userId: "u1", conceptNodeId: "c1", numQuestions: 5, difficulty: "medium", explicitConcept: true });
    expect(JSON.parse(lastCall()[1].body as string)).toMatchObject({ explicit_concept: true });
  });

  it("omits explicit_concept for every other generate", async () => {
    await generateQuiz({ userId: "u1", conceptNodeId: "c1", numQuestions: 5, difficulty: "medium", explicitConcept: false });
    expect(JSON.parse(lastCall()[1].body as string)).not.toHaveProperty("explicit_concept");
  });

  it("omits source_attempt_id entirely when there is nothing to practise from", async () => {
    await generateQuiz({
      userId: "u1",
      conceptNodeId: "c1",
      numQuestions: 5,
      difficulty: "medium",
      sourceAttemptId: null,
    });
    expect(JSON.parse(lastCall()[1].body as string)).not.toHaveProperty("source_attempt_id");
  });

  // The hashes are internal (`_INTERNAL_QUESTION_KEYS` strips them from every
  // response), so the client cannot name items even if it wanted to — the
  // server derives them from the attempt's own recorded answers.
  it("never sends question hashes", async () => {
    await generateQuiz({
      userId: "u1",
      conceptNodeId: "c1",
      numQuestions: 2,
      difficulty: "medium",
      sourceAttemptId: "attempt-9",
    });
    expect(JSON.parse(lastCall()[1].body as string))
      .not.toHaveProperty("missed_question_hashes");
  });
});

describe("answerQuestion", () => {
  it("posts the 0-based index pair plus the 1-based wire question id", async () => {
    await answerQuestion("a-1", { questionIndex: 2, selectedIndex: 0, questionId: 3 });
    const [url, init] = lastCall();
    expect(url).toBe("/api/quiz/attempts/a-1/answer");
    expect(JSON.parse(init.body as string)).toEqual({
      question_index: 2,
      selected_index: 0,
      question_id: 3,
    });
  });

  it("omits time_ms — nothing reads it back (G10)", async () => {
    await answerQuestion("a-1", { questionIndex: 0, selectedIndex: 1, questionId: 1 });
    const body = JSON.parse(lastCall()[1].body as string) as Record<string, unknown>;
    expect("time_ms" in body).toBe(false);
  });

  // Learning-loop spec §13 A132: the stated confidence is A127's label, sent
  // only when one was chosen — a skip is absent, never a default level.
  it.each(["guessing", "fairly_sure", "sure"] as const)("sends a chosen confidence as its label (%s)", async level => {
    await answerQuestion("a-1", { questionIndex: 0, selectedIndex: 1, questionId: 1, confidence: level });
    expect(JSON.parse(lastCall()[1].body as string)).toEqual({
      question_index: 0,
      selected_index: 1,
      question_id: 1,
      confidence: level,
    });
  });

  it.each([undefined, null])("sends no confidence key at all for a skip (%s)", async confidence => {
    await answerQuestion("a-1", { questionIndex: 0, selectedIndex: 1, questionId: 1, confidence });
    const body = JSON.parse(lastCall()[1].body as string) as Record<string, unknown>;
    expect("confidence" in body).toBe(false);
  });

  it("carries the confidence beside a written answer too", async () => {
    await answerQuestion("a-1", {
      questionIndex: 0, selectedIndex: null, questionId: 1, answerText: "base case", confidence: "sure",
    });
    expect(JSON.parse(lastCall()[1].body as string)).toEqual({
      question_index: 0,
      answer_text: "base case",
      question_id: 1,
      confidence: "sure",
    });
  });

  it("url-encodes the attempt id", async () => {
    await answerQuestion("a/1", { questionIndex: 0, selectedIndex: 0, questionId: 1 });
    expect(lastCall()[0]).toBe("/api/quiz/attempts/a%2F1/answer");
  });
});

describe("submitQuiz", () => {
  it("posts quiz_id plus the local answers as the belt-and-braces payload", async () => {
    await submitQuiz("a-1", [{ question_id: 1, selected_label: "B" }]);
    const [url, init] = lastCall();
    expect(url).toBe("/api/quiz/submit");
    expect(JSON.parse(init.body as string)).toEqual({
      quiz_id: "a-1",
      answers: [{ question_id: 1, selected_label: "B" }],
      tz_offset_min: new Date().getTimezoneOffset(),
    });
  });

  it("sends the student's time-zone offset, so the due count reads their local day's review (#866 K17)", async () => {
    const spy = vi.spyOn(Date.prototype, "getTimezoneOffset").mockReturnValue(300);
    try {
      await submitQuiz("a-1", []);
      expect(JSON.parse(lastCall()[1].body as string).tz_offset_min).toBe(300);
    } finally {
      spy.mockRestore();
    }
  });

  it("accepts an empty answers list (recorded rows win at reconciliation)", async () => {
    await submitQuiz("a-1", []);
    expect(JSON.parse(lastCall()[1].body as string).answers).toEqual([]);
  });
});

describe("listAttempts", () => {
  it("scopes by user id and omits absent pagination params", async () => {
    await listAttempts("u1");
    expect(lastCall()[0]).toBe("/api/quiz/attempts?user_id=u1");
  });

  it("passes limit and offset through", async () => {
    await listAttempts("u 1", { limit: 20, offset: 40 });
    expect(lastCall()[0]).toBe("/api/quiz/attempts?user_id=u+1&limit=20&offset=40");
  });
});

describe("getQuizPlan", () => {
  it("asks for every course when no course is named", async () => {
    await getQuizPlan("u1");
    expect(lastCall()[0]).toBe("/api/quiz/plan?user_id=u1");
  });

  it("sends the course a queue is for", async () => {
    await getQuizPlan("u 1", "c 1");
    expect(lastCall()[0]).toBe("/api/quiz/plan?user_id=u+1&course_id=c+1");
  });
});

describe("getAttempt", () => {
  it("GETs the resume route", async () => {
    fetchMock().mockResolvedValue(jsonResponse({ quiz_id: "a-1", resumable: true }));
    const detail = await getAttempt("a-1");
    expect(lastCall()[0]).toBe("/api/quiz/attempts/a-1");
    expect(detail.quiz_id).toBe("a-1");
  });
});

describe("abandonAttempt", () => {
  it("POSTs the abandon route with no body (G4)", async () => {
    fetchMock().mockResolvedValue(
      jsonResponse({
        quiz_id: "a-1",
        status: "abandoned",
        abandoned_at: "2026-08-23T02:00:00+00:00",
      }),
    );
    const out = await abandonAttempt("a-1");
    const [url, init] = lastCall();
    expect(url).toBe("/api/quiz/attempts/a-1/abandon");
    expect(init.method).toBe("POST");
    expect(init.body).toBeUndefined();
    expect(out.status).toBe("abandoned");
  });

  it("url-encodes the attempt id", async () => {
    await abandonAttempt("a/1");
    expect(lastCall()[0]).toBe("/api/quiz/attempts/a%2F1/abandon");
  });
});

describe("describeConcept", () => {
  it("unwraps the description and sends the course LABEL, not an id", async () => {
    fetchMock().mockResolvedValue(jsonResponse({ description: "A way to solve X." }));
    const out = await describeConcept("u1", "Recursion", "CS 330 — Algorithms");
    const [url, init] = lastCall();
    expect(url).toBe("/api/graph/u1/concept-description");
    expect(JSON.parse(init.body as string)).toEqual({
      concept: "Recursion",
      course_label: "CS 330 — Algorithms",
    });
    expect(out).toBe("A way to solve X.");
  });

  it("sends a null course label when none is known", async () => {
    fetchMock().mockResolvedValue(jsonResponse({ description: "d" }));
    await describeConcept("u1", "Recursion");
    expect(JSON.parse(lastCall()[1].body as string).course_label).toBeNull();
  });
});

describe("every call is same-origin and cookie-bearing", () => {
  it("sends credentials: include", async () => {
    await fetchQuizConfig();
    const [url, init] = lastCall();
    expect(url.startsWith("/api/")).toBe(true);
    expect(init.credentials).toBe("include");
  });
});
