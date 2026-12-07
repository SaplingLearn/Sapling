import { describe, expect, it } from "vitest";
import {
  canExit,
  canSubmitAnswer,
  conceptIdsOf,
  defaultConfigFor,
  errorReturnPhase,
  firstUnansweredIndex,
  initialSession,
  reduce,
  type QuizEvent,
  type StartRequest,
  isUnanswered,
  nextUnansweredIndex,
} from "./machine";
import type { EntryRequest } from "./source";
import type {
  AnswerResult,
  AttemptDetail,
  GenerateResult,
  QuizConfig,
  QuizPrefs,
  QuizSession,
  QuizSource,
  SubmitResult,
  WireQuestion,
} from "./types";

const CONFIG: QuizConfig = {
  num_questions: { min: 1, max: 10, options: [3, 5, 10] },
  difficulties: ["easy", "medium", "hard", "adaptive"],
  question_types: ["multiple_choice"],
};

const PREFS: QuizPrefs = { count: null, difficulty: null, feedback: "at-end" };

it("does not skip an unsent written draft when resuming", () => {
  const session = initialSession({ source: { kind: "nav" } }, CONFIG, PREFS);
  const resumed = reduce(session, { type: "RESUME", stored: null, detail: {
    quiz_id: "written", concept_node_id: "c1", difficulty: "medium", resumable: true,
    status: "in_progress", questions: [{ id: 1, type: "short_answer", question: "Name it", options: [], difficulty: "easy" }],
    responses: [], score: null, total: null, created_at: "2026-10-18T00:00:00Z",
  } });
  const draft = reduce(resumed, { type: "WRITE", text: "  " });
  expect(canSubmitAnswer(draft)).toBe(false);
  const ready = reduce(draft, { type: "WRITE", text: "WHO" });
  expect(canSubmitAnswer(ready)).toBe(true);
  expect(firstUnansweredIndex(ready.items)).toBe(0);
});

it("restores recorded written answers from the server on a different device", () => {
  const session = initialSession({ source: { kind: "nav" } }, CONFIG, PREFS);
  const resumed = reduce(session, { type: "RESUME", stored: null, detail: {
    quiz_id: "written", concept_node_id: "c1", difficulty: "medium", resumable: true,
    status: "in_progress", questions: [{ id: 1, type: "numeric", question: "Half?", options: [], difficulty: "easy" }],
    responses: [{ question_index: 0, selected_index: null, answer_text: "1/2", is_correct: true, answered_at: "2026-10-18T00:00:00Z" }],
    score: null, total: null, created_at: "2026-10-18T00:00:00Z",
  } });
  expect(resumed.items[0].answerText).toBe("1/2");
  expect(resumed.phase).toBe("answered");
  expect(reduce(resumed, { type: "NEXT" }).phase).toBe("submitting");
});

const TREE_SOURCE: QuizSource = {
  kind: "tree",
  returnTo: "/tree?node=c1",
  conceptId: "c1",
};

function entry(overrides: Partial<EntryRequest> = {}): EntryRequest {
  return { source: TREE_SOURCE, ...overrides };
}

function question(id: number): WireQuestion {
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

function generated(count: number, requested = count): GenerateResult {
  return {
    quiz_id: "attempt-1",
    questions: Array.from({ length: count }, (_, i) => question(i + 1)),
    requested_difficulty: "medium",
    resolved_difficulty: "medium",
    requested_count: requested,
    delivered_count: count,
  };
}

function answered(index: number, isCorrect = true, recorded = true): AnswerResult {
  return {
    question_index: index,
    question_id: index + 1,
    is_correct: isCorrect,
    correct_index: 1,
    explanation: `because ${index}`,
    next_question: null,
    recorded,
  };
}

const SUBMITTED: SubmitResult = {
  score: 2,
  total: 3,
  mastery_before: 0.25,
  mastery_after: 0.31,
  results: [],
};

function startOf(conceptId = "c1"): StartRequest {
  return {
    intent: "practice",
    scope: { kind: "concept", conceptId },
    conceptId,
    courseId: "course-1",
  };
}

/** home → generating → active, with `n` questions delivered. */
function activeSession(
  n = 3,
  feedback: "as-you-go" | "at-end" = "at-end",
  entryOverrides: Partial<EntryRequest> = {},
): QuizSession {
  const base = initialSession(entry(entryOverrides), CONFIG, { ...PREFS, feedback });
  const generating = reduce(base, {
    type: "START",
    start: startOf(),
    config: base.config,
  });
  return reduce(generating, { type: "GENERATED", result: generated(n) });
}

/**
 * Answers every question. In at-end mode the last recorded answer lands on
 * `submitting`; in as-you-go mode it stops on `answered` (the student still has
 * to press "See results"), which is what the FINISH cases below need.
 */
function answerAll(session: QuizSession): QuizSession {
  let s = session;
  const last = session.items.length - 1;
  for (let i = 0; i <= last; i += 1) {
    s = reduce(s, { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(i) });
    if (s.phase === "answered" && i < last) s = reduce(s, { type: "NEXT" });
  }
  return s;
}

describe("defaultConfigFor", () => {
  it("prefers 5 questions and medium difficulty when the config offers them", () => {
    expect(defaultConfigFor(CONFIG, PREFS)).toEqual({
      count: 5,
      difficulty: "medium",
      feedback: "at-end",
      // W7.8: a quiz is a Practice session unless Exam Twin is chosen.
      sessionMode: "practice",
    });
  });

  it("falls back to the middle option and the first difficulty otherwise", () => {
    const odd: QuizConfig = {
      num_questions: { min: 2, max: 8, options: [2, 4, 8] },
      difficulties: ["gentle", "brutal"],
      question_types: ["multiple_choice"],
    };
    expect(defaultConfigFor(odd, PREFS)).toEqual({
      count: 4,
      difficulty: "gentle",
      feedback: "at-end",
      sessionMode: "practice",
    });
  });

  it("lets stored prefs win over the config-derived defaults", () => {
    expect(defaultConfigFor(CONFIG, { count: 10, difficulty: "hard", feedback: "as-you-go" }))
      .toEqual({ count: 10, difficulty: "hard", feedback: "as-you-go", sessionMode: "practice" });
  });

  it("degrades to a single scalar default before /config resolves", () => {
    const out = defaultConfigFor(null, PREFS);
    expect(out.count).toBeGreaterThan(0);
    expect(out.difficulty).toBeTruthy();
  });
});

describe("initialSession", () => {
  it("opens on home with the entry's source and concept", () => {
    const s = initialSession(entry({ concept: "c1" }), CONFIG, PREFS);
    expect(s.phase).toBe("home");
    expect(s.source).toEqual(TREE_SOURCE);
    expect(s.conceptId).toBe("c1");
    expect(s.scope).toEqual({ kind: "concept", conceptId: "c1" });
    expect(s.items).toEqual([]);
    expect(s.attemptId).toBeNull();
    expect(s.error).toBeNull();
  });

  it("opens a due entry on an empty due queue (the home hook fills it)", () => {
    const s = initialSession(entry({ scope: "due" }), CONFIG, PREFS);
    expect(s.scope).toEqual({ kind: "due", queue: [] });
  });

  it("opens a course entry on an empty course queue", () => {
    const s = initialSession(entry({ course: "course-9" }), CONFIG, PREFS);
    expect(s.scope).toEqual({ kind: "course", courseId: "course-9", queue: [] });
    expect(s.courseId).toBe("course-9");
  });
});

describe("home ⇄ configuring", () => {
  it("CONFIGURE opens and closes the config surface", () => {
    const home = initialSession(entry(), CONFIG, PREFS);
    const configuring = reduce(home, { type: "CONFIGURE", open: true });
    expect(configuring.phase).toBe("configuring");
    expect(reduce(configuring, { type: "CONFIGURE", open: false }).phase).toBe("home");
  });

  it("ignores CONFIGURE outside home/configuring", () => {
    const active = activeSession();
    expect(reduce(active, { type: "CONFIGURE", open: true })).toBe(active);
  });
});

describe("START → GENERATED", () => {
  it("clears the previous attempt when generating", () => {
    const results = reduce(answerAll(activeSession(1)), {
      type: "SUBMITTED",
      result: SUBMITTED,
      xp: null,
    });
    expect(results.phase).toBe("results");

    const generating = reduce(results, { type: "START", start: startOf("c2"), config: results.config });
    expect(generating.phase).toBe("generating");
    expect(generating.attemptId).toBeNull();
    expect(generating.items).toEqual([]);
    expect(generating.result).toBeNull();
    expect(generating.cursor).toBe(0);
  });

  it("lands on active at cursor 0 with one item per question", () => {
    const s = activeSession(3);
    expect(s.phase).toBe("active");
    expect(s.cursor).toBe(0);
    expect(s.attemptId).toBe("attempt-1");
    expect(s.items.map(i => i.index)).toEqual([0, 1, 2]);
    expect(s.items.every(i => i.selectedIndex === null && i.verdict === null)).toBe(true);
  });

  it("flags a short delivery", () => {
    const base = initialSession(entry(), CONFIG, PREFS);
    const generating = reduce(base, { type: "START", start: startOf(), config: base.config });
    expect(reduce(generating, { type: "GENERATED", result: generated(3) }).deliveredShort).toBe(false);
    expect(reduce(generating, { type: "GENERATED", result: generated(2, 5) }).deliveredShort).toBe(true);
  });

  it("treats a zero-question delivery as a generation failure", () => {
    const base = initialSession(entry(), CONFIG, PREFS);
    const generating = reduce(base, { type: "START", start: startOf(), config: base.config });
    const s = reduce(generating, { type: "GENERATED", result: generated(0, 5) });
    expect(s.phase).toBe("error");
    expect(s.error?.code).toBe("QUIZ_GENERATION_FAILED");
  });

  it("GENERATE_FAILED lands on error whose dismissal returns home", () => {
    const base = initialSession(entry(), CONFIG, PREFS);
    const generating = reduce(base, { type: "START", start: startOf(), config: base.config });
    const failed = reduce(generating, {
      type: "GENERATE_FAILED",
      error: { code: "QUIZ_GENERATION_TIMEOUT", message: "slow", retryable: true },
    });
    expect(failed.phase).toBe("error");
    expect(errorReturnPhase(failed)).toBe("home");
    expect(reduce(failed, { type: "DISMISS_ERROR" }).phase).toBe("home");
    expect(reduce(failed, { type: "DISMISS_ERROR" }).error).toBeNull();
  });

  it("ignores GENERATED outside generating", () => {
    const active = activeSession();
    expect(reduce(active, { type: "GENERATED", result: generated(3) })).toBe(active);
  });
});

describe("answering — as-you-go", () => {
  it("SELECT records the choice without advancing", () => {
    const s = reduce(activeSession(3, "as-you-go"), { type: "SELECT", index: 2 });
    expect(s.phase).toBe("active");
    expect(s.cursor).toBe(0);
    expect(s.items[0].selectedIndex).toBe(2);
  });

  it("ANSWER_RECORDED reveals the verdict and holds on answered", () => {
    let s = reduce(activeSession(3, "as-you-go"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0, false) });
    expect(s.phase).toBe("answered");
    expect(s.cursor).toBe(0);
    expect(s.items[0].verdict).toEqual({
      isCorrect: false,
      correctIndex: 1,
      explanation: "because 0",
    });
  });

  it("NEXT advances from answered, and reaches submitting on the last item", () => {
    let s = activeSession(2, "as-you-go");
    s = reduce(s, { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    s = reduce(s, { type: "NEXT" });
    expect(s.phase).toBe("active");
    expect(s.cursor).toBe(1);

    s = reduce(s, { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(1) });
    expect(s.phase).toBe("answered");
    expect(reduce(s, { type: "NEXT" }).phase).toBe("submitting");
  });
});

describe("answering — at-end", () => {
  it("ANSWER_RECORDED advances straight past the verdict", () => {
    let s = reduce(activeSession(3, "at-end"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    expect(s.phase).toBe("active");
    expect(s.cursor).toBe(1);
    // The verdict is still stored — only its display is deferred.
    expect(s.items[0].verdict).not.toBeNull();
  });

  it("goes to submitting when the last answer is recorded", () => {
    let s = reduce(activeSession(1, "at-end"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    expect(s.phase).toBe("submitting");
  });
});

describe("submitting and results", () => {
  it("SUBMITTED carries the result and the XP delta into results", () => {
    const s = reduce(answerAll(activeSession(2)), {
      type: "SUBMITTED",
      result: SUBMITTED,
      xp: { before: 100, after: 130, streak: 4 },
    });
    expect(s.phase).toBe("results");
    expect(s.result).toEqual(SUBMITTED);
    expect(s.xp).toEqual({ before: 100, after: 130, streak: 4 });
  });

  it("SUBMIT_FAILED lands on an error that returns to submitting", () => {
    const s = reduce(answerAll(activeSession(2)), {
      type: "SUBMIT_FAILED",
      error: { code: "QUIZ_ATTEMPT_ALREADY_COMPLETED", message: "scored", retryable: false },
    });
    expect(s.phase).toBe("error");
    expect(s.error?.code).toBe("QUIZ_ATTEMPT_ALREADY_COMPLETED");
    expect(errorReturnPhase(s)).toBe("submitting");
    expect(reduce(s, { type: "DISMISS_ERROR" }).phase).toBe("submitting");
  });

  it("ANSWER_FAILED returns to active, not to home", () => {
    const s = reduce(reduce(activeSession(3), { type: "SELECT", index: 1 }), {
      type: "ANSWER_FAILED",
      error: { code: "NETWORK", message: "offline", retryable: true },
    });
    expect(s.phase).toBe("error");
    expect(errorReturnPhase(s)).toBe("active");
    expect(reduce(s, { type: "DISMISS_ERROR" }).phase).toBe("active");
  });
});

describe("leaving and resuming", () => {
  it("REQUEST_LEAVE / CANCEL_LEAVE round-trips back to active", () => {
    const active = activeSession(3);
    const confirming = reduce(active, { type: "REQUEST_LEAVE" });
    expect(confirming.phase).toBe("confirm-leave");
    expect(reduce(confirming, { type: "CANCEL_LEAVE" }).phase).toBe("active");
  });

  it("CANCEL_LEAVE returns to answered when the current verdict is showing", () => {
    let s = reduce(activeSession(3, "as-you-go"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    const confirming = reduce(s, { type: "REQUEST_LEAVE" });
    expect(confirming.phase).toBe("confirm-leave");
    expect(reduce(confirming, { type: "CANCEL_LEAVE" }).phase).toBe("answered");
  });

  it("CONFIRM_LEAVE parks the session on paused", () => {
    const paused = reduce(reduce(activeSession(3), { type: "REQUEST_LEAVE" }), {
      type: "CONFIRM_LEAVE",
    });
    expect(paused.phase).toBe("paused");
    expect(paused.attemptId).toBe("attempt-1");
  });
});

describe("RESUME", () => {
  function detail(selected: number[]): AttemptDetail {
    return {
      quiz_id: "attempt-1",
      status: "in_progress",
      resumable: true,
      difficulty: "medium",
      concept_node_id: "c1",
      questions: [question(1), question(2), question(3)],
      responses: selected.map((selected_index, question_index) => ({
        question_index,
        selected_index,
        is_correct: true,
        answered_at: "2026-08-22T10:00:00Z",
      })),
      score: null,
      total: null,
      created_at: "2026-08-22T09:00:00Z",
    };
  }

  it("lands on the first unanswered item", () => {
    const home = initialSession(entry(), CONFIG, PREFS);
    const s = reduce(home, { type: "RESUME", detail: detail([1, 2]), stored: null });
    expect(s.phase).toBe("active");
    expect(s.cursor).toBe(2);
    expect(s.attemptId).toBe("attempt-1");
    expect(s.items[0].selectedIndex).toBe(1);
    expect(s.items[2].selectedIndex).toBeNull();
  });

  it("restores verdicts and scope from the stored session", () => {
    let mid = reduce(activeSession(3, "as-you-go"), { type: "SELECT", index: 1 });
    mid = reduce(mid, { type: "ANSWER_RECORDED", result: answered(0) });
    const stored = reduce(reduce(mid, { type: "REQUEST_LEAVE" }), { type: "CONFIRM_LEAVE" });

    const home = initialSession(entry(), CONFIG, PREFS);
    const s = reduce(home, { type: "RESUME", detail: detail([1]), stored });
    expect(s.items[0].verdict).toEqual({
      isCorrect: true,
      correctIndex: 1,
      explanation: "because 0",
    });
    expect(s.config.feedback).toBe("as-you-go");
    expect(s.cursor).toBe(1);
  });

  it("shows the last verdict again when every question is already answered", () => {
    let mid = activeSession(3, "as-you-go");
    for (let i = 0; i < 3; i += 1) {
      mid = reduce(mid, { type: "SELECT", index: 1 });
      mid = reduce(mid, { type: "ANSWER_RECORDED", result: answered(i) });
      if (i < 2) mid = reduce(mid, { type: "NEXT" });
    }
    const home = initialSession(entry(), CONFIG, PREFS);
    const s = reduce(home, { type: "RESUME", detail: detail([1, 1, 1]), stored: mid });
    expect(s.cursor).toBe(2);
    expect(s.phase).toBe("answered");
  });

  it("ignores a stored session that belongs to another attempt", () => {
    const other = { ...activeSession(3), attemptId: "attempt-other" };
    const home = initialSession(entry(), CONFIG, PREFS);
    const s = reduce(home, { type: "RESUME", detail: detail([1]), stored: other });
    expect(s.items[0].verdict).toBeNull();
    expect(s.source).toEqual(TREE_SOURCE);
  });
});

describe("results exits", () => {
  function resultsSession(scope: QuizSession["scope"]): QuizSession {
    const base = { ...answerAll(activeSession(3)), scope };
    return reduce(base, { type: "SUBMITTED", result: SUBMITTED, xp: null });
  }

  it("PRACTISE_MISSED generates a review attempt on the same concept", () => {
    const s = reduce(resultsSession({ kind: "concept", conceptId: "c1" }), {
      type: "PRACTISE_MISSED",
      missedCount: 2,
      numQuestions: 2,
    });
    expect(s.phase).toBe("generating");
    expect(s.intent).toBe("review");
    expect(s.scope).toEqual({ kind: "missed", conceptId: "c1", missedCount: 2 });
    expect(s.config.count).toBe(2);
    expect(s.config.difficulty).toBe("medium");
  });

  it("PRACTISE_MISSED names the finished attempt as the source to re-serve (G5)", () => {
    const results = resultsSession({ kind: "concept", conceptId: "c1" });
    expect(results.attemptId).toBe("attempt-1");
    const s = reduce(results, { type: "PRACTISE_MISSED", missedCount: 2, numQuestions: 2 });
    // The attempt itself is cleared for the new generation; its id survives as
    // the thing the next generate practises from.
    expect(s.attemptId).toBeNull();
    expect(s.sourceAttemptId).toBe("attempt-1");
    expect(s.reserved).toBeNull();
  });

  it("an ordinary START never carries a source attempt over", () => {
    // Practise the misses, sit that quiz, then start a different concept from
    // its results — the next generate must be an ordinary one.
    const practising = reduce(
      resultsSession({ kind: "concept", conceptId: "c1" }),
      { type: "PRACTISE_MISSED", missedCount: 2, numQuestions: 2 },
    );
    const practised = reduce(
      answerAll(reduce(practising, { type: "GENERATED", result: generated(2) })),
      { type: "SUBMITTED", result: SUBMITTED, xp: null },
    );
    expect(practised.sourceAttemptId).toBe("attempt-1");

    const s = reduce(practised, {
      type: "START", start: startOf("c2"), config: practised.config,
    });
    expect(s.phase).toBe("generating");
    expect(s.sourceAttemptId).toBeNull();
  });

  it("GENERATED records how much of the quiz was re-served (G5)", () => {
    const practising = reduce(
      resultsSession({ kind: "concept", conceptId: "c1" }),
      { type: "PRACTISE_MISSED", missedCount: 2, numQuestions: 2 },
    );
    const s = reduce(practising, {
      type: "GENERATED",
      result: {
        ...generated(2),
        source: { attempt_id: "attempt-1", reserved_count: 2, regenerated_count: 0 },
      },
    });
    expect(s.reserved).toEqual({ reservedCount: 2, regeneratedCount: 0 });
  });

  it("GENERATED leaves `reserved` null when the response says nothing about a source", () => {
    expect(activeSession(2).reserved).toBeNull();
  });

  it("EXIT clears the source attempt so the next quiz is an ordinary one", () => {
    const practising = reduce(
      resultsSession({ kind: "concept", conceptId: "c1" }),
      { type: "PRACTISE_MISSED", missedCount: 1, numQuestions: 1 },
    );
    const finished = reduce(
      reduce(
        answerAll(reduce(practising, {
          type: "GENERATED",
          result: {
            ...generated(1),
            source: { attempt_id: "attempt-1", reserved_count: 1, regenerated_count: 0 },
          },
        })),
        { type: "SUBMITTED", result: SUBMITTED, xp: null },
      ),
      { type: "EXIT" },
    );
    expect(finished.sourceAttemptId).toBeNull();
    expect(finished.reserved).toBeNull();
  });

  it("NEXT_IN_QUEUE advances to the next concept in the queue", () => {
    const s = reduce(resultsSession({ kind: "due", queue: ["c1", "c2", "c3"] }), {
      type: "NEXT_IN_QUEUE",
    });
    expect(s.phase).toBe("generating");
    expect(s.queueIndex).toBe(1);
    expect(s.conceptId).toBe("c2");
  });

  it("EXIT from results resets to a clean home session", () => {
    const s = reduce(resultsSession({ kind: "concept", conceptId: "c1" }), { type: "EXIT" });
    expect(s.phase).toBe("home");
    expect(s.result).toBeNull();
    expect(s.items).toEqual([]);
    expect(s.attemptId).toBeNull();
  });
});

describe("FLAG", () => {
  it("toggles the current item and stays in the same phase", () => {
    const active = activeSession(3);
    const flagged = reduce(active, { type: "FLAG" });
    expect(flagged.phase).toBe("active");
    expect(flagged.items[0].flagged).toBe(true);
    expect(reduce(flagged, { type: "FLAG" }).items[0].flagged).toBe(false);
  });

  it("is a no-op when there is no current item", () => {
    const home = initialSession(entry(), CONFIG, PREFS);
    expect(reduce(home, { type: "FLAG" })).toBe(home);
  });
});

describe("FINISH", () => {
  it("submits once every question is answered", () => {
    const s = answerAll(activeSession(2, "as-you-go"));
    // answerAll leaves the last item on `answered` in as-you-go mode.
    expect(reduce(s, { type: "FINISH" }).phase).toBe("submitting");
  });

  it("is ignored while questions remain unanswered", () => {
    const s = activeSession(3);
    expect(reduce(s, { type: "FINISH" })).toBe(s);
  });
});

describe("FAILED and SET_CONFIG (the two events beyond §4's list)", () => {
  const ABANDONED = {
    code: "QUIZ_ATTEMPT_ABANDONED" as const,
    message: "expired",
    retryable: false,
  };

  it("FAILED surfaces a resume failure on quiz home", () => {
    const home = initialSession(entry(), CONFIG, PREFS);
    const failed = reduce(home, { type: "FAILED", error: ABANDONED });
    expect(failed.phase).toBe("error");
    expect(failed.error).toEqual(ABANDONED);
    expect(reduce(failed, { type: "DISMISS_ERROR" }).phase).toBe("home");
  });

  it("FAILED never clobbers a live attempt", () => {
    const active = activeSession(3);
    expect(reduce(active, { type: "FAILED", error: ABANDONED })).toBe(active);
    const confirming = reduce(active, { type: "REQUEST_LEAVE" });
    expect(reduce(confirming, { type: "FAILED", error: ABANDONED })).toBe(confirming);
  });

  it("FAILED does not overwrite an error already on screen", () => {
    const home = initialSession(entry(), CONFIG, PREFS);
    const first = reduce(home, { type: "FAILED", error: ABANDONED });
    const second = reduce(first, {
      type: "FAILED",
      error: { code: "NETWORK", message: "offline", retryable: true },
    });
    expect(second).toBe(first);
  });

  it("SET_CONFIG holds an Adjust-dialog choice made without starting", () => {
    const home = initialSession(entry(), CONFIG, PREFS);
    const tuned = reduce(home, {
      type: "SET_CONFIG",
      config: { count: 10, difficulty: "hard", feedback: "as-you-go" },
    });
    expect(tuned.config).toEqual({ count: 10, difficulty: "hard", feedback: "as-you-go" });
    expect(tuned.phase).toBe("home");
  });

  it("SET_CONFIG is ignored mid-quiz — the attempt is already generated", () => {
    const active = activeSession(3);
    expect(
      reduce(active, {
        type: "SET_CONFIG",
        config: { count: 10, difficulty: "hard", feedback: "as-you-go" },
      }),
    ).toBe(active);
  });
});

// ── The six invariants (§4) ────────────────────────────────────────────────

describe("invariant 1 — nothing walks out of a live quiz by accident", () => {
  const LEAVERS: QuizEvent[] = [
    { type: "EXIT" },
    { type: "CONFIGURE", open: true },
    { type: "GENERATED", result: generated(3) },
    { type: "PRACTISE_MISSED", missedCount: 1, numQuestions: 1 },
    { type: "NEXT_IN_QUEUE" },
    { type: "RESUME", detail: { ...({} as AttemptDetail) }, stored: null },
    { type: "SUBMITTED", result: SUBMITTED, xp: null },
    { type: "DISMISS_ERROR" },
    { type: "CANCEL_LEAVE" },
    { type: "FAILED", error: { code: "NETWORK", message: "offline", retryable: true } },
    { type: "SET_CONFIG", config: { count: 10, difficulty: "hard", feedback: "as-you-go" } },
    { type: "START", start: startOf("c9"), config: { count: 3, difficulty: "easy", feedback: "at-end" } },
    { type: "NEXT" },
    { type: "FINISH" },
    { type: "CONFIDENCE", level: "sure" },
    { type: "CONFIDENCE", level: null },
  ];

  it("no event takes active to home or to an exit", () => {
    const active = activeSession(3);
    for (const event of LEAVERS) {
      const next = reduce(active, event);
      expect(next.phase, `${event.type} from active`).toBe("active");
    }
  });

  it("no event takes answered to home or to an exit", () => {
    let s = reduce(activeSession(3, "as-you-go"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    expect(s.phase).toBe("answered");
    for (const event of LEAVERS) {
      // NEXT is the submit path out of `answered`, not a way to walk out — its
      // own transitions are pinned in "answering — as-you-go" above.
      if (event.type === "NEXT") continue;
      expect(reduce(s, event).phase, `${event.type} from answered`).toBe("answered");
    }
  });

  it("the only ways out are CONFIRM_LEAVE and the submit path", () => {
    const active = activeSession(1);
    expect(
      reduce(reduce(active, { type: "REQUEST_LEAVE" }), { type: "CONFIRM_LEAVE" }).phase,
    ).toBe("paused");

    let s = reduce(active, { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    expect(s.phase).toBe("submitting");
  });

  it("canExit is false for every live phase", () => {
    const active = activeSession(3);
    expect(canExit(active)).toBe(false);
    expect(canExit(reduce(active, { type: "REQUEST_LEAVE" }))).toBe(false);
    expect(canExit({ ...active, phase: "submitting" })).toBe(false);
    expect(canExit({ ...active, phase: "home" })).toBe(true);
    expect(canExit({ ...active, phase: "results" })).toBe(true);
    expect(canExit({ ...active, phase: "paused" })).toBe(true);
  });
});

describe("#760 — a pending request is never a dead end", () => {
  const generatingSession = () => {
    const base = initialSession(entry(), CONFIG, PREFS);
    return reduce(base, { type: "START", start: startOf("c1"), config: base.config });
  };

  it("CANCEL from generating goes home on the same concept", () => {
    const generating = generatingSession();
    expect(generating.phase).toBe("generating");
    const s = reduce(generating, { type: "CANCEL" });
    expect(s.phase).toBe("home");
    expect(s.conceptId).toBe("c1");
    expect(s.attemptId).toBeNull();
    expect(s.sourceAttemptId).toBeNull();
  });

  it("a GENERATED arriving after CANCEL is refused", () => {
    const cancelled = reduce(generatingSession(), { type: "CANCEL" });
    expect(reduce(cancelled, { type: "GENERATED", result: generated(3) })).toBe(cancelled);
  });

  it("generating is exitable; nothing live exists client-side yet", () => {
    const generating = generatingSession();
    expect(canExit(generating)).toBe(true);
    expect(reduce(generating, { type: "EXIT" }).phase).toBe("home");
  });

  it("CANCEL from submitting returns INTO the quiz, on the final verdict", () => {
    const submitting = answerAll(activeSession(2));
    expect(submitting.phase).toBe("submitting");
    const s = reduce(submitting, { type: "CANCEL" });
    expect(s.phase).toBe("answered");
    expect(s.attemptId).toBe(submitting.attemptId);
    expect(s.items).toBe(submitting.items);
    // …from where the ordinary ways on (See results again) and out (Leave) work.
    expect(reduce(s, { type: "NEXT" }).phase).toBe("submitting");
    expect(reduce(s, { type: "REQUEST_LEAVE" }).phase).toBe("confirm-leave");
  });

  it("a dismissed submit error can still be left, via CANCEL", () => {
    const failed = reduce(answerAll(activeSession(2)), {
      type: "SUBMIT_FAILED",
      error: { code: "NETWORK", message: "offline", retryable: true },
    });
    const parked = reduce(failed, { type: "DISMISS_ERROR" });
    expect(parked.phase).toBe("submitting");
    expect(reduce(parked, { type: "CANCEL" }).phase).toBe("answered");
  });

  it("submitting is still not exitable — the attempt is live", () => {
    expect(canExit(answerAll(activeSession(2)))).toBe(false);
  });

  it("CANCEL is ignored everywhere else", () => {
    const active = activeSession(3);
    expect(reduce(active, { type: "CANCEL" })).toBe(active);
    const home = initialSession(entry(), CONFIG, PREFS);
    expect(reduce(home, { type: "CANCEL" })).toBe(home);
  });

  it("FAILED (a stale resume) never replaces a generation in flight", () => {
    const generating = generatingSession();
    expect(
      reduce(generating, { type: "FAILED", error: { code: "NETWORK", message: "x", retryable: true } }),
    ).toBe(generating);
  });
});

describe("invariant 2 — source survives the whole session", () => {
  const NOTE_SOURCE: QuizSource = {
    kind: "notes",
    returnTo: "/notetaker?note=n7",
    conceptId: "c1",
    noteId: "n7",
  };

  it("is identical on entry, on paused, on results and on exit", () => {
    const start = initialSession({ source: NOTE_SOURCE, concept: "c1" }, CONFIG, PREFS);
    expect(start.source).toEqual(NOTE_SOURCE);

    const active = reduce(
      reduce(start, { type: "START", start: startOf(), config: start.config }),
      { type: "GENERATED", result: generated(2) },
    );
    expect(active.source).toEqual(NOTE_SOURCE);

    const paused = reduce(reduce(active, { type: "REQUEST_LEAVE" }), { type: "CONFIRM_LEAVE" });
    expect(paused.source).toEqual(NOTE_SOURCE);

    const results = reduce(answerAll(active), { type: "SUBMITTED", result: SUBMITTED, xp: null });
    expect(results.source).toEqual(NOTE_SOURCE);

    expect(reduce(results, { type: "EXIT" }).source).toEqual(NOTE_SOURCE);
  });

  it("survives a queue hop and a practise-missed restart", () => {
    const start = initialSession({ source: NOTE_SOURCE, scope: "due" }, CONFIG, PREFS);
    const active = reduce(
      reduce(start, {
        type: "START",
        start: { intent: "practice", scope: { kind: "due", queue: ["c1", "c2"] }, conceptId: "c1", courseId: null },
        config: start.config,
      }),
      { type: "GENERATED", result: generated(1) },
    );
    const results = reduce(answerAll(active), { type: "SUBMITTED", result: SUBMITTED, xp: null });
    expect(reduce(results, { type: "NEXT_IN_QUEUE" }).source).toEqual(NOTE_SOURCE);
    expect(
      reduce(results, { type: "PRACTISE_MISSED", missedCount: 1, numQuestions: 1 }).source,
    ).toEqual(NOTE_SOURCE);
  });
});

describe("invariant 3 — answered then unmounted resumes where it left off", () => {
  it("restores the cursor to the first unanswered item and keeps the source", () => {
    // Answer question 1, then the tab goes away mid-quiz.
    let s = reduce(activeSession(3, "as-you-go"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    const stored = s;
    expect(stored.source).toEqual(TREE_SOURCE);

    // A fresh mount: a brand-new home session, then RESUME off the wire.
    const fresh = initialSession(entry(), CONFIG, PREFS);
    const resumed = reduce(fresh, {
      type: "RESUME",
      stored,
      detail: {
        quiz_id: "attempt-1",
        status: "in_progress",
        resumable: true,
        difficulty: "medium",
        concept_node_id: "c1",
        questions: [question(1), question(2), question(3)],
        responses: [
          { question_index: 0, selected_index: 1, is_correct: true, answered_at: "2026-08-22T10:00:00Z" },
        ],
        score: null,
        total: null,
        created_at: "2026-08-22T09:00:00Z",
      },
    });

    expect(resumed.phase).toBe("active");
    expect(resumed.cursor).toBe(1);
    expect(resumed.source).toEqual(TREE_SOURCE);
    expect(firstUnansweredIndex(resumed.items)).toBe(1);
  });
});

describe("invariant 4 — SELECT is ignored once the verdict is showing", () => {
  it("keeps the recorded choice", () => {
    let s = reduce(activeSession(3, "as-you-go"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    expect(s.phase).toBe("answered");

    const after = reduce(s, { type: "SELECT", index: 3 });
    expect(after).toBe(s);
    expect(after.items[0].selectedIndex).toBe(1);
  });

  it("SUBMIT_ANSWER is gated by canSubmitAnswer, and never moves the session", () => {
    const s = activeSession(3);
    expect(canSubmitAnswer(s)).toBe(false);

    const selected = reduce(s, { type: "SELECT", index: 0 });
    expect(canSubmitAnswer(selected)).toBe(true);

    // SUBMIT_ANSWER is state-neutral BY DESIGN (the request is the hook's job),
    // so it must not move the session in either direction.
    expect(reduce(s, { type: "SUBMIT_ANSWER" })).toBe(s);
    expect(reduce(selected, { type: "SUBMIT_ANSWER" })).toBe(selected);
  });

  it("canSubmitAnswer is false when the cursor points at no item at all", () => {
    const empty = { ...activeSession(1), items: [], cursor: 0 };
    expect(canSubmitAnswer(empty)).toBe(false);
    const past = { ...activeSession(1), cursor: 9 };
    expect(canSubmitAnswer(past)).toBe(false);
  });
});

describe("a stale or duplicate ANSWER_RECORDED never drags the cursor backwards", () => {
    it("ignores a response for an item the student has already passed", () => {
    let s = reduce(activeSession(3, "at-end"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    expect(s.cursor).toBe(1);

    // The duplicate from a double-click lands late. At-end would otherwise put
    // the cursor back to index 0 + 1, re-asking a question already answered.
    const after = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    expect(after).toBe(s);
    expect(after.cursor).toBe(1);
  });

  it("ignores a second response for the CURRENT item once it has a verdict", () => {
    let s = reduce(activeSession(3, "at-end"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    s = reduce(s, { type: "SELECT", index: 2 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(1) });
    expect(s.cursor).toBe(2);

    const replay = reduce(s, { type: "ANSWER_RECORDED", result: answered(1, false) });
    expect(replay).toBe(s);
    expect(s.items[1].verdict?.isCorrect).toBe(true);
  });

  it("still advances a first response with recorded:false (invariant 6 intact)", () => {
    let s = reduce(activeSession(3, "at-end"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0, true, false) });
    expect(s.cursor).toBe(1);
  });
});

describe("invariant 5 — NEXT_IN_QUEUE past the end is ignored", () => {
  it("stops at the last queue entry", () => {
    const base = { ...answerAll(activeSession(1)), scope: { kind: "due" as const, queue: ["c1", "c2"] } };
    const results = reduce(base, { type: "SUBMITTED", result: SUBMITTED, xp: null });

    const second = reduce(results, { type: "NEXT_IN_QUEUE" });
    expect(second.queueIndex).toBe(1);

    const atEnd = { ...results, queueIndex: 1 };
    expect(reduce(atEnd, { type: "NEXT_IN_QUEUE" })).toBe(atEnd);
  });

  it("is ignored for a scope with no queue at all", () => {
    const results = reduce(answerAll(activeSession(1)), {
      type: "SUBMITTED",
      result: SUBMITTED,
      xp: null,
    });
    expect(reduce(results, { type: "NEXT_IN_QUEUE" })).toBe(results);
  });
});

describe("invariant 6 — an unrecorded replay still advances", () => {
  it("treats recorded:false exactly like recorded:true", () => {
    let s = reduce(activeSession(3, "at-end"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0, true, false) });
    expect(s.phase).toBe("active");
    expect(s.cursor).toBe(1);
    expect(s.items[0].verdict).not.toBeNull();
  });

  it("still reaches submitting on the last item", () => {
    let s = reduce(activeSession(1, "at-end"), { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0, false, false) });
    expect(s.phase).toBe("submitting");
  });
});

describe("stated confidence (learning-loop spec §13 A132)", () => {
  it("every generated item starts with no level", () => {
    const s = activeSession(3);
    expect(s.items.map(i => i.confidence)).toEqual([null, null, null]);
  });

  it("CONFIDENCE states, changes and takes back the current item's level, and nothing else", () => {
    const active = activeSession(3);
    const sure = reduce(active, { type: "CONFIDENCE", level: "sure" });
    expect(sure.items[0].confidence).toBe("sure");
    expect(sure.items[1].confidence).toBeNull();
    // Answer state, not a phase change: no request, Submit is not waited on.
    expect(sure.phase).toBe("active");
    expect(sure.cursor).toBe(0);
    expect(canSubmitAnswer(sure)).toBe(false);
    const guessing = reduce(sure, { type: "CONFIDENCE", level: "guessing" });
    expect(guessing.items[0].confidence).toBe("guessing");
    const cleared = reduce(guessing, { type: "CONFIDENCE", level: null });
    expect(cleared.items[0].confidence).toBeNull();
  });

  it("an unchanged level returns the same session, so nothing is re-persisted", () => {
    const sure = reduce(activeSession(3), { type: "CONFIDENCE", level: "sure" });
    expect(reduce(sure, { type: "CONFIDENCE", level: "sure" })).toBe(sure);
    const none = activeSession(3);
    expect(reduce(none, { type: "CONFIDENCE", level: null })).toBe(none);
  });

  it("is never required: a skipped item answers and advances like any other", () => {
    let s = reduce(activeSession(2, "at-end"), { type: "SELECT", index: 1 });
    expect(canSubmitAnswer(s)).toBe(true);
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    expect(s.cursor).toBe(1);
    expect(s.items[0].confidence).toBeNull();
  });

  it("keeps the level the answer was sent with once it is recorded", () => {
    let s = reduce(activeSession(3, "as-you-go"), { type: "CONFIDENCE", level: "fairly_sure" });
    s = reduce(s, { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    expect(s.phase).toBe("answered");
    expect(s.items[0].confidence).toBe("fairly_sure");
    // The server keeps the first response: a change now would describe an
    // answer it never went with.
    expect(reduce(s, { type: "CONFIDENCE", level: "sure" })).toBe(s);
    expect(reduce(s, { type: "CONFIDENCE", level: null })).toBe(s);
  });

  it("is refused outside a live, unanswered item", () => {
    const active = activeSession(3);
    const leaving = reduce(active, { type: "REQUEST_LEAVE" });
    expect(reduce(leaving, { type: "CONFIDENCE", level: "sure" })).toBe(leaving);
    const submitting = { ...active, phase: "submitting" as const };
    expect(reduce(submitting, { type: "CONFIDENCE", level: "sure" })).toBe(submitting);
    const home = initialSession(entry(), CONFIG, PREFS);
    expect(reduce(home, { type: "CONFIDENCE", level: "sure" })).toBe(home);
    const answeredAhead = {
      ...active,
      items: active.items.map((i, n) =>
        n === 0 ? { ...i, verdict: { isCorrect: true, correctIndex: 1, explanation: "" } } : i),
    };
    expect(reduce(answeredAhead, { type: "CONFIDENCE", level: "sure" })).toBe(answeredAhead);
  });

  it("a fresh generation drops every level of the previous quiz", () => {
    const sure = reduce(activeSession(1, "at-end"), { type: "CONFIDENCE", level: "sure" });
    const results = reduce(
      reduce(reduce(sure, { type: "SELECT", index: 1 }), { type: "ANSWER_RECORDED", result: answered(0) }),
      { type: "SUBMITTED", result: SUBMITTED, xp: null },
    );
    const again = reduce(reduce(results, { type: "START", start: startOf(), config: results.config }), {
      type: "GENERATED",
      result: generated(1),
    });
    expect(again.items[0].confidence).toBeNull();
  });

  describe("RESUME", () => {
    function detailWith(responses: AttemptDetail["responses"]): AttemptDetail {
      return {
        quiz_id: "attempt-1",
        status: "in_progress",
        resumable: true,
        difficulty: "medium",
        concept_node_id: "c1",
        questions: [question(1), question(2), question(3)],
        responses,
        score: null,
        total: null,
        created_at: "2026-11-08T09:00:00Z",
      };
    }
    const at = "2026-11-08T10:00:00Z";

    it("an answered question's level is its recorded response's; an unanswered one's is the saved choice", () => {
      // What this browser saved: "fairly_sure" on Q1, a stale "guessing" on Q2
      // and the not-yet-sent "guessing" on Q3. The server recorded Q1 with
      // "sure" and Q2 with none stated.
      const saved = activeSession(3, "at-end");
      const paused: QuizSession = {
        ...saved,
        phase: "paused",
        cursor: 2,
        items: saved.items.map((i, n) => ({ ...i, confidence: n === 0 ? "fairly_sure" : "guessing" })),
      };
      const home = initialSession(entry(), CONFIG, PREFS);
      const s = reduce(home, {
        type: "RESUME",
        stored: paused,
        detail: detailWith([
          { question_index: 0, selected_index: 1, is_correct: true, confidence: "sure", answered_at: at },
          { question_index: 1, selected_index: 0, is_correct: false, confidence: null, answered_at: at },
        ]),
      });
      // The server's word for both answered questions; the saved choice for the open one.
      expect(s.items.map(i => i.confidence)).toEqual(["sure", null, "guessing"]);
      expect(s.cursor).toBe(2);
      expect(s.phase).toBe("active");
    });

    it("a response from a backend before A132 (no confidence key) restores none", () => {
      const home = initialSession(entry(), CONFIG, PREFS);
      const s = reduce(home, {
        type: "RESUME",
        stored: null,
        detail: detailWith([{ question_index: 0, selected_index: 1, is_correct: true, answered_at: at }]),
      });
      expect(s.items.map(i => i.confidence)).toEqual([null, null, null]);
    });

    it("a record saved before A132 (items without the field) resumes with no level", () => {
      const legacy = activeSession(3);
      const stored: QuizSession = {
        ...legacy,
        phase: "paused",
        items: legacy.items.map(i => {
          const copy = { ...i };
          delete copy.confidence;
          return copy;
        }),
      };
      const home = initialSession(entry(), CONFIG, PREFS);
      const s = reduce(home, { type: "RESUME", stored, detail: detailWith([]) });
      expect(s.items.map(i => i.confidence)).toEqual([null, null, null]);
    });
  });
});

describe("moving between questions (GO_TO)", () => {
  it("opens a question ahead to skip to, and answering it moves on to the one skipped", () => {
    let s = activeSession(3, "at-end");
    s = reduce(s, { type: "GO_TO", index: 2 });
    expect(s.cursor).toBe(2);
    expect(s.phase).toBe("active");
    s = reduce(s, { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(2) });
    // Not submitting: question 1 and 2 (indexes 0, 1) are still open.
    expect(s.phase).toBe("active");
    expect(s.cursor).toBe(0);
  });

  it("submits once every question is answered, whichever was last", () => {
    let s = activeSession(2, "at-end");
    s = reduce(s, { type: "GO_TO", index: 1 });
    s = reduce(s, { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(1) });
    s = reduce(s, { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    expect(s.phase).toBe("submitting");
  });

  it("goes back to an answered question as answered, locked", () => {
    let s = activeSession(3, "as-you-go");
    s = reduce(s, { type: "SELECT", index: 1 });
    s = reduce(s, { type: "ANSWER_RECORDED", result: answered(0) });
    s = reduce(s, { type: "NEXT" });
    s = reduce(s, { type: "GO_TO", index: 0 });
    expect(s.cursor).toBe(0);
    expect(s.phase).toBe("answered");
    // Selecting does nothing there: the answer is recorded.
    expect(reduce(s, { type: "SELECT", index: 3 }).items[0].selectedIndex).toBe(1);
    // Next carries on to the first question still to answer.
    expect(reduce(s, { type: "NEXT" }).cursor).toBe(1);
  });

  it("drops an unsubmitted multiple-choice pick when moving off it", () => {
    let s = activeSession(3, "at-end");
    s = reduce(s, { type: "SELECT", index: 2 });
    s = reduce(s, { type: "GO_TO", index: 1 });
    expect(s.items[0].selectedIndex).toBeNull();
    // ...so it still counts as unanswered.
    expect(nextUnansweredIndex(s.items, 1)).toBe(2);
    expect(isUnanswered(s.items[0])).toBe(true);
  });

  it("is refused outside a question on screen", () => {
    const s = activeSession(3, "at-end");
    for (const phase of ["submitting", "confirm-leave", "generating", "results"] as const) {
      expect(reduce({ ...s, phase }, { type: "GO_TO", index: 1 }).cursor).toBe(0);
    }
    expect(reduce(s, { type: "GO_TO", index: 7 })).toBe(s);
  });
});

describe("one quiz over several concepts", () => {
  const entry: EntryRequest = { concepts: ["n2", "n1", "n3"], source: { kind: "dashboard", returnTo: "/dashboard/graph" } };
  const question = (id: number, conceptNodeId: string): WireQuestion => ({
    id, question: `Q${id}?`, options: [{ label: "A", text: "a" }, { label: "B", text: "b" }],
    difficulty: "medium", concept_node_id: conceptNodeId,
  });

  it("opens on the concepts the link named, keyed on the first", () => {
    const session = initialSession(entry, CONFIG, PREFS);
    expect(session.scope).toEqual({ kind: "concepts", conceptIds: ["n2", "n1", "n3"] });
    expect(session.conceptId).toBe("n2");
    expect(conceptIdsOf(session.scope)).toEqual(["n2", "n1", "n3"]);
  });

  it("is one attempt, not a queue of them", () => {
    const session = initialSession(entry, CONFIG, PREFS);
    const results = { ...session, phase: "results" as const };
    expect(reduce(results, { type: "NEXT_IN_QUEUE" })).toBe(results);
  });

  it("names no concept list for any single-concept scope", () => {
    expect(conceptIdsOf({ kind: "concept", conceptId: "n1" })).toBeNull();
    expect(conceptIdsOf({ kind: "course", courseId: "c", queue: ["n1", "n2"] })).toBeNull();
    expect(conceptIdsOf({ kind: "due", queue: ["n1", "n2"] })).toBeNull();
    expect(conceptIdsOf({ kind: "missed", conceptId: "n1", missedCount: 2 })).toBeNull();
    expect(conceptIdsOf({ kind: "concepts", conceptIds: ["n1"] })).toBeNull();
  });

  it("practises the missed ones over the same concepts", () => {
    const start: StartRequest = {
      intent: "practice", scope: { kind: "concepts", conceptIds: ["n2", "n1"] }, conceptId: "n2", courseId: null,
    };
    const home = initialSession({ source: { kind: "nav" } }, CONFIG, PREFS);
    const generating = reduce(home, { type: "START", start, config: home.config });
    const active = reduce(generating, {
      type: "GENERATED",
      result: {
        quiz_id: "a-1", questions: [question(1, "n2"), question(2, "n1")],
        requested_difficulty: "medium", resolved_difficulty: "medium", requested_count: 2, delivered_count: 2,
      },
    });
    expect(active.items.map(i => i.question.concept_node_id)).toEqual(["n2", "n1"]);
    const again = reduce({ ...active, phase: "results" }, { type: "PRACTISE_MISSED", missedCount: 1, numQuestions: 1 });
    expect(again.phase).toBe("generating");
    expect(again.scope).toEqual({ kind: "missed", conceptId: "n2", missedCount: 1, conceptIds: ["n2", "n1"] });
    expect(conceptIdsOf(again.scope)).toEqual(["n2", "n1"]);
    expect(again.sourceAttemptId).toBe("a-1");
  });

  it("leaves a single-concept practice run's scope as it was", () => {
    const home = initialSession({ concept: "n1", source: { kind: "nav" } }, CONFIG, PREFS);
    const results = { ...home, phase: "results" as const, attemptId: "a-1" };
    expect(reduce(results, { type: "PRACTISE_MISSED", missedCount: 2, numQuestions: 2 }).scope)
      .toEqual({ kind: "missed", conceptId: "n1", missedCount: 2 });
  });

  it("resumes an attempt over several concepts as one, on another device", () => {
    const detail: AttemptDetail = {
      quiz_id: "a-1", concept_node_id: "n2", concept_node_ids: ["n2", "n1"], difficulty: "medium",
      resumable: true, status: "in_progress", questions: [question(1, "n2"), question(2, "n1")],
      responses: [], score: null, total: null, created_at: "2026-12-01T00:00:00Z",
    };
    const session = initialSession({ source: { kind: "nav" } }, CONFIG, PREFS);
    const resumed = reduce(session, { type: "RESUME", stored: null, detail });
    expect(resumed.scope).toEqual({ kind: "concepts", conceptIds: ["n2", "n1"] });
    expect(resumed.conceptId).toBe("n2");
    const single = reduce(session, {
      type: "RESUME", stored: null, detail: { ...detail, concept_node_ids: undefined },
    });
    expect(single.scope).toEqual({ kind: "concept", conceptId: "n2" });
  });
});
