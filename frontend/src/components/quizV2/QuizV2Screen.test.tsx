// @vitest-environment jsdom
/**
 * Quiz v2's one stateful component (Phase 3 step 17; spec §9.1, §9.6).
 *
 * Everything below `QuizV2Screen` is presentational and already tested
 * without a network. What is left — and what nothing else covers — is the
 * GLUE: which screen the URL and the machine add up to, and the handful of
 * requests whose timing is a correctness question rather than a detail.
 *
 * A session has three screens: Building your quiz, the question, and the
 * summary (owner decision, 2026-12-08). Nothing is confirmed in between: a
 * built quiz opens on question 1, the retry questions follow the main
 * round, and every quiz ends on the summary.
 *
 * Choosing and opening a quiz is the quiz home's (`launcher/`), and is
 * tested there; this screen is a session's own page.
 *
 * The screens themselves are stubbed to their testids: this is about which
 * one renders and what was called, not about what they look like.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const push = vi.fn();
const replace = vi.fn();
const params = { value: new URLSearchParams() };
// One router object for the life of the file, as Next gives one for the
// life of a page: a new object per render would re-create every callback
// that closes over it, and the "exactly once" tests below would be testing
// the mock.
const router = { push, replace, refresh: vi.fn() };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => params.value,
}));

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));

const api = vi.hoisted(() => ({
  fetchConfig: vi.fn(),
  fetchSession: vi.fn(),
  startSession: vi.fn(),
  create: vi.fn(),
  follow: vi.fn(),
  readyItems: vi.fn(),
  abandon: vi.fn(),
  complete: vi.fn(),
  answer: vi.fn(),
  retrySet: vi.fn(),
}));

vi.mock("@/lib/quizV2/api", () => ({
  fetchQuizV2Config: (...a: unknown[]) => api.fetchConfig(...a),
  fetchQuizV2Session: (...a: unknown[]) => api.fetchSession(...a),
  startQuizV2Session: (...a: unknown[]) => api.startSession(...a),
  abandonQuizV2Session: (...a: unknown[]) => api.abandon(...a),
  completeQuizV2Session: (...a: unknown[]) => api.complete(...a),
  createQuizV2Session: (...a: unknown[]) => api.create(...a),
  followQuizV2Generation: (...a: unknown[]) => api.follow(...a),
  fetchQuizV2ReadyItems: (...a: unknown[]) => api.readyItems(...a),
  answerQuizV2Item: (...a: unknown[]) => api.answer(...a),
  fetchQuizV2RetrySet: (...a: unknown[]) => api.retrySet(...a),
  saveQuizV2Progress: vi.fn(() => Promise.resolve({ saved: true, version: 0 })),
  fetchQuizV2Hint: vi.fn(),
  newClientRequestId: () => "req_1",
  reportQuizV2Item: vi.fn(),
  selfAssessQuizV2Item: vi.fn(),
  skipQuizV2Item: vi.fn(),
}));

// The screens, as their testids. Which one rendered is the whole question.
vi.mock("./QuizV2Loading", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  QuizV2Loading: () => <div data-testid="quiz-v2-loading" />,
}));
vi.mock("./QuizV2Session", () => ({
  // The stub keeps Leave, Continue and the retry round's way out, because
  // the screen owns what each DOES and the session only owns the button.
  QuizV2Session: ({
    state,
    title,
    exit,
    onCheck,
    onNext,
    onSkipToResults,
  }: {
    state: { round: string; items: { id: string }[]; index: number };
    title?: string;
    exit?: { label: string; href: string; onLeave?: () => void } | null;
    onCheck?: () => void;
    onNext?: () => void;
    onSkipToResults?: () => void;
  }) => (
    <div
      data-testid="quiz-v2-session"
      data-round={state.round}
      data-item={state.items[state.index]?.id}
      data-title={title}
      data-exit={exit ? `${exit.label}|${exit.href}` : ""}
    >
      <button type="button" data-testid="quiz-v2-leave" onClick={exit?.onLeave}>
        Leave
      </button>
      <button type="button" data-testid="quiz-v2-check" onClick={onCheck}>
        Check
      </button>
      <button type="button" data-testid="quiz-v2-next" onClick={onNext}>
        Continue
      </button>
      <button type="button" data-testid="quiz-v2-retry-skip" onClick={onSkipToResults}>
        Skip to results
      </button>
    </div>
  ),
}));
vi.mock("./QuizV2Summary", () => ({
  QuizV2Summary: ({ exit, onRunAgain }: { exit?: unknown; onRunAgain?: () => void }) => (
    <div data-testid="quiz-v2-summary" data-own-exit={exit ? "true" : "false"}>
      <button type="button" data-testid="quiz-v2-summary-again" onClick={onRunAgain}>Again</button>
    </div>
  ),
}));
vi.mock("./QuizV2States", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
}));

import { ApiError } from "@/lib/apiError";

import { QuizV2Screen } from "./QuizV2Screen";
import { sessionHref } from "./sessionPanes";

const CONFIG = {
  types: [{ key: "mc", name: "Multiple choice", group: "Recall", recommended_ms: 45000 }],
  presets: [{ key: "ai_next_exam", name: "Best for next exam", blurb: "", types: ["mc"] }],
  lengths: [{ key: "standard", name: "Standard", items: 12 }],
};

const SESSION = {
  id: "qs_1",
  entry: "builder",
  status: "ready",
  length: "standard",
  preset: "ai_next_exam",
  types: ["mc"],
  stopwatch_on: true,
  elapsed_ms: 0,
  budget_ms: 600_000,
};

const ITEM = {
  id: "qi_1",
  session_id: "qs_1",
  position: 0,
  type: "mc",
  difficulty: "medium",
  payload: {},
  recommended_ms: 45_000,
  responses: [],
};

/** A session that exists and has no questions yet (handoff §10.3). */
const BEING_WRITTEN = {
  session: {
    ...SESSION,
    status: "generating",
    generation_json: { state: "running", wanted: 2 },
    plan: { slots: [{ position: 0, type: "mc" }, { position: 1, type: "mc" }], concepts: ["n1"] },
  },
  items: [],
  resume_position: null,
  concepts: [],
};

/** A generation that writes one question and finishes, with no drama. */
function readyStream() {
  return (async function* () {
    yield { event: "status", step: "read", detail: "" };
    yield { event: "question_ready", item_id: "qi_1", position: 0, ready: 1, wanted: 2 };
    yield { event: "ready", session_id: "qs_1", items: 1, short: true };
  })();
}

const view = (query = "") => {
  params.value = new URLSearchParams(query);
  return render(<QuizV2Screen />);
};

/** `/quiz/session/[attemptId]`: the session's own page. */
const viewSession = (query = "") => {
  params.value = new URLSearchParams(query);
  return render(<QuizV2Screen sessionId="qs_1" />);
};

beforeEach(() => {
  api.fetchConfig.mockResolvedValue(CONFIG);
  api.fetchSession.mockResolvedValue({
    session: SESSION,
    items: [ITEM],
    resume_position: 0,
    concepts: [],
  });
  api.startSession.mockResolvedValue(SESSION);
  api.abandon.mockResolvedValue({ ...SESSION, status: "abandoned" });
  api.complete.mockResolvedValue({
    session: { ...SESSION, status: "completed" },
    score: { correct: 1, answered: 1, total: 1 },
    items: [ITEM],
  });
  api.create.mockResolvedValue({ session_id: "qs_1", wanted: 2 });
  api.follow.mockImplementation(() => readyStream());
  api.readyItems.mockResolvedValue({ items: [ITEM] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ── which screen (§9.1) ─────────────────────────────────────────────────────

// ── a quiz is opened, then followed (handoff §10.3) ─────────────────────────

it("keeps where the student came from on the session's URL, and nothing else", () => {
  const from = new URLSearchParams("concept=n1&start=1&from=hub&return=%2Fstudy&course=c1");
  expect(sessionHref("qs 1", from)).toBe(
    "/quiz/session/qs%201?from=hub&return=%2Fstudy&course=c1",
  );
  expect(sessionHref("qs_1", null)).toBe("/quiz/session/qs_1");
});

it("draws nothing of Setup while a session's page is opening", async () => {
  // The student did not come to this URL to choose anything.
  api.fetchSession.mockReturnValue(new Promise(() => undefined));
  viewSession();
  expect(await screen.findByTestId("quiz-v2-opening")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-setup")).toBeNull();
  expect(screen.queryByTestId("quiz-v2-builder")).toBeNull();
});

it("goes from Building straight to the first question, with no preview", async () => {
  api.fetchSession.mockResolvedValue(BEING_WRITTEN);
  viewSession();
  // It listens for the questions, on this session.
  await waitFor(() => expect(api.follow.mock.calls[0].slice(0, 2)).toEqual(["u1", "qs_1"]));
  await waitFor(() => expect(api.readyItems).toHaveBeenCalledWith("u1", "qs_1"));
  // The generation finishes and the student is on question 1: started by
  // the screen, once, with nothing to confirm on the way.
  expect(await screen.findByTestId("quiz-v2-session")).toHaveAttribute("data-item", "qi_1");
  expect(api.startSession).toHaveBeenCalledTimes(1);
  expect(api.startSession).toHaveBeenCalledWith("u1", "qs_1");
  expect(screen.queryByTestId("quiz-v2-session-preview")).toBeNull();
});

it("opens a quiz that was built and never started on question 1", async () => {
  // `ready`: what the Study hub's Resume card and the quiz history link to.
  const { rerender } = viewSession();
  expect(await screen.findByTestId("quiz-v2-session")).toHaveAttribute("data-item", "qi_1");
  expect(screen.queryByTestId("quiz-v2-session-preview")).toBeNull();
  // Its generation is over, so there is nothing to follow.
  expect(api.follow).not.toHaveBeenCalled();
  rerender(<QuizV2Screen sessionId="qs_1" />);
  expect(api.startSession).toHaveBeenCalledTimes(1);
});

it("holds Building until the first question exists, and only then starts", async () => {
  // The gate exists before the stream starts, so release() opens it whether
  // or not the generator has reached its await yet (on a slow runner the
  // loading screen can show first, and a release assigned inside the
  // generator was still the no-op). Initialised rather than null: assigning
  // inside the executor is invisible to TypeScript's flow analysis.
  let release: () => void = () => {};
  const gate = new Promise<void>((r) => {
    release = r;
  });
  api.fetchSession.mockResolvedValue(BEING_WRITTEN);
  api.follow.mockImplementation(() =>
    (async function* () {
      await gate;
      yield { event: "question_ready", item_id: "qi_1", position: 0, ready: 1, wanted: 2 };
      yield { event: "ready", session_id: "qs_1", items: 1, short: true };
    })(),
  );
  const { container } = viewSession();
  expect(await screen.findByTestId("quiz-v2-loading")).toBeInTheDocument();
  expect(container.querySelector('[data-screen="loading"]')).not.toBeNull();
  // The server refuses to start a quiz with no question to start on.
  expect(api.startSession).not.toHaveBeenCalled();

  release();
  expect(await screen.findByTestId("quiz-v2-session")).toBeInTheDocument();
  expect(api.startSession).toHaveBeenCalledTimes(1);
});

it("says so when a built quiz cannot be opened, without building another", async () => {
  // Building has no question to float a message over, and a student left
  // on it would wait for ever.
  api.startSession.mockRejectedValue(new Error("offline"));
  viewSession();
  const alert = await screen.findByTestId("quiz-v2-error");
  expect(alert).toHaveAttribute("data-code", "QUIZ_V2_START_FAILED");
  expect(screen.getByTestId("quiz-v2-error-retry")).toBeInTheDocument();
  expect(api.startSession).toHaveBeenCalledTimes(1);
  expect(api.create).not.toHaveBeenCalled();
});

it("shows a quiz that has closed as closed, not as one to try again", async () => {
  api.startSession.mockRejectedValue(
    new ApiError("closed", 409, { code: "QUIZ_V2_SESSION_CLOSED" }),
  );
  viewSession();
  const alert = await screen.findByTestId("quiz-v2-error");
  expect(alert).toHaveAttribute("data-code", "QUIZ_V2_SESSION_CLOSED");
  expect(screen.queryByTestId("quiz-v2-error-retry")).toBeNull();
});

// ── resuming (§9.6) ─────────────────────────────────────────────────────────

it("walks back into a session the link names, without starting it again", async () => {
  // Its clock is already running; a second start would reset `started_at`
  // and report a forty-minute quiz as a two-minute one.
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "in_progress" },
    items: [ITEM],
    resume_position: 0,
    concepts: [],
  });
  view("session=qs_1&from=hub");
  expect(await screen.findByTestId("quiz-v2-session")).toBeInTheDocument();
  await waitFor(() => expect(api.fetchSession).toHaveBeenCalledWith("u1", "qs_1"));
  expect(api.startSession).not.toHaveBeenCalled();
  expect(api.create).not.toHaveBeenCalled();
});

it("says so rather than hanging when the session is gone", async () => {
  api.fetchSession.mockRejectedValue(new Error("404"));
  view("session=qs_gone&from=hub");
  expect(await screen.findByTestId("quiz-v2-error")).toBeInTheDocument();
});

// ── failures ────────────────────────────────────────────────────────────────

it("says so when the writing fails before the student has started", async () => {
  api.fetchSession.mockResolvedValue(BEING_WRITTEN);
  api.follow.mockImplementation(() =>
    (async function* () {
      yield { event: "error", code: "QUIZ_V2_GENERATION_FAILED", retryable: true };
    })(),
  );
  viewSession();
  expect(await screen.findByTestId("quiz-v2-error")).toBeInTheDocument();
});

it("rebuilds a failed quiz from what its own row says", async () => {
  // The choices that built it were made on the quiz home, a navigation
  // ago. They are not in this component; they are on the session.
  api.fetchSession.mockResolvedValue({
    ...BEING_WRITTEN,
    session: {
      ...BEING_WRITTEN.session,
      status: "failed",
      course_id: "c1",
      generation_json: { state: "failed", error: "QUIZ_V2_GENERATION_FAILED", retryable: true },
    },
  });
  viewSession();
  fireEvent.click(await screen.findByTestId("quiz-v2-error-retry"));
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  expect(api.create.mock.calls[0][1]).toMatchObject({
    course_id: "c1",
    length: "standard",
    preset: "ai_next_exam",
    types: ["mc"],
    concepts: ["n1"],
  });
});

it("goes back to the quiz home to change the mix", async () => {
  api.fetchSession.mockResolvedValue({
    ...BEING_WRITTEN,
    session: {
      ...BEING_WRITTEN.session,
      status: "failed",
      generation_json: { state: "failed", error: "QUIZ_V2_GENERATION_FAILED", retryable: true },
    },
  });
  viewSession("from=hub&course=c1");
  fireEvent.click(await screen.findByTestId("quiz-v2-error-setup"));
  expect(push).toHaveBeenCalledWith("/quiz?course=c1&from=hub");
});

it("runs without the catalog", async () => {
  // The catalog only names a question's type. A session is not held up,
  // or refused, because it did not load.
  api.fetchConfig.mockRejectedValue(new Error("down"));
  viewSession();
  expect(await screen.findByTestId("quiz-v2-session")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-error")).toBeNull();
});

// ── leaving keeps the session, finishing finalises it ───────────────────────

it("abandons the session when the student leaves, then goes", async () => {
  // §9.6's dialog promises the progress is saved. `POST /abandon` is what
  // makes that true: an abandoned session is resumable for seven days and
  // is what the Study hub's card finds.
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "in_progress" },
    items: [ITEM],
    resume_position: 0,
    concepts: [],
  });
  view("session=qs_1&from=hub");
  expect(await screen.findByTestId("quiz-v2-session")).toBeInTheDocument();
  fireEvent.click(screen.getByTestId("quiz-v2-leave"));
  fireEvent.click(await screen.findByTestId("quiz-v2-leave-confirm"));
  await waitFor(() => expect(api.abandon).toHaveBeenCalledWith("u1", "qs_1"));
  expect(push).toHaveBeenCalledWith("/study");
});

it("leaves even when the abandon call fails", async () => {
  // The answers were committed one at a time as they were given. A failed
  // POST costs the resume card, not the work — and holding a student on a
  // screen over a request they cannot see would be the app arguing.
  api.abandon.mockRejectedValue(new Error("offline"));
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "in_progress" },
    items: [ITEM],
    resume_position: 0,
    concepts: [],
  });
  view("session=qs_1&from=hub");
  expect(await screen.findByTestId("quiz-v2-session")).toBeInTheDocument();
  fireEvent.click(screen.getByTestId("quiz-v2-leave"));
  fireEvent.click(await screen.findByTestId("quiz-v2-leave-confirm"));
  await waitFor(() => expect(push).toHaveBeenCalledWith("/study"));
});

it("finalises a finished session exactly once", async () => {
  // The streak and the completion achievements only exist for a FINISHED
  // session; the evidence was already written answer by answer.
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "completed" },
    items: [ITEM],
    resume_position: null,
    concepts: [],
  });
  const { rerender } = view("session=qs_1&from=hub");
  expect(await screen.findByTestId("quiz-v2-summary")).toBeInTheDocument();
  rerender(<QuizV2Screen />);
  rerender(<QuizV2Screen />);
  await waitFor(() => expect(api.complete).toHaveBeenCalledTimes(1));
  expect(api.complete).toHaveBeenCalledWith("u1", "qs_1");
});

it("still shows the summary when the finalise fails", async () => {
  // It is drawn from answers the student watched being graded.
  api.complete.mockRejectedValue(new Error("down"));
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "completed" },
    items: [ITEM],
    resume_position: null,
    concepts: [],
  });
  view("session=qs_1&from=hub");
  expect(await screen.findByTestId("quiz-v2-summary")).toBeInTheDocument();
});

it("sends the version it last saw, and stops when another tab has moved on", async () => {
  // §3.6: the server refuses a write from a tab the session has left
  // behind. The screen says so and offers the one thing that helps.
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "in_progress", version: 4 },
    items: [ITEM],
    resume_position: 0,
    concepts: [],
  });
  api.answer.mockRejectedValue(new ApiError("stale", 409, { code: "QUIZ_V2_STALE" }));
  view("session=qs_1&from=hub");
  fireEvent.click(await screen.findByTestId("quiz-v2-check"));
  await waitFor(() => expect(api.answer).toHaveBeenCalledTimes(1));
  expect(api.answer.mock.calls[0][2]).toMatchObject({ version: 4 });
  expect(await screen.findByTestId("quiz-v2-stale-dialog")).toBeInTheDocument();
  expect(screen.getByRole("dialog")).toHaveAccessibleName("This quiz is open in another tab");
  expect(screen.getByTestId("quiz-v2-stale-reload")).toBeInTheDocument();
});

// ── the retry round follows the main one (§9.3) ─────────────────────────────

const WRONG = {
  outcome: "wrong",
  credit: 0,
  feedback: { verdict: "wrong", explanation: "", parts: [] },
  key: {},
  mastery: { moved: false, concepts: [] },
  can_try_again: false,
};

/** A one-question quiz, answered wrong and continued past. */
async function missTheOnlyQuestion() {
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "in_progress" },
    items: [ITEM],
    resume_position: 0,
    concepts: [],
  });
  api.answer.mockResolvedValue(WRONG);
  viewSession("from=hub");
  fireEvent.click(await screen.findByTestId("quiz-v2-check"));
  await waitFor(() => expect(api.answer).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByTestId("quiz-v2-next"));
}

it("asks the retry questions straight after a main round with a miss", async () => {
  api.retrySet.mockResolvedValue({
    items: [{ ...ITEM, id: "qi_r1" }],
  });
  await missTheOnlyQuestion();
  // No intro: the next thing on screen is the first retry question.
  await waitFor(() => expect(api.retrySet).toHaveBeenCalledWith("u1", "qs_1"));
  await waitFor(() =>
    expect(screen.getByTestId("quiz-v2-session")).toHaveAttribute("data-round", "retry"),
  );
  expect(screen.getByTestId("quiz-v2-session")).toHaveAttribute("data-item", "qi_r1");
  expect(screen.queryByTestId("quiz-v2-retry-intro")).toBeNull();
  expect(api.retrySet).toHaveBeenCalledTimes(1);
  expect(api.complete).not.toHaveBeenCalled();
});

it("skips the rest of the retry round to the results", async () => {
  api.retrySet.mockResolvedValue({
    items: [{ ...ITEM, id: "qi_r1" }, { ...ITEM, id: "qi_r2" }],
  });
  await missTheOnlyQuestion();
  await waitFor(() =>
    expect(screen.getByTestId("quiz-v2-session")).toHaveAttribute("data-round", "retry"),
  );
  fireEvent.click(screen.getByTestId("quiz-v2-retry-skip"));
  expect(await screen.findByTestId("quiz-v2-summary")).toBeInTheDocument();
  expect(api.complete).toHaveBeenCalledWith("u1", "qs_1");
});

it("ends on the summary when the retry round has nothing to ask", async () => {
  // No new version of the missed question exists, or the request failed.
  api.retrySet.mockRejectedValue(new Error("down"));
  await missTheOnlyQuestion();
  expect(await screen.findByTestId("quiz-v2-summary")).toBeInTheDocument();
});

it("ends on the summary, with no retry round, when nothing was missed", async () => {
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "in_progress" },
    items: [ITEM],
    resume_position: 0,
    concepts: [],
  });
  api.answer.mockResolvedValue({ ...WRONG, outcome: "correct", credit: 1 });
  viewSession("from=hub");
  fireEvent.click(await screen.findByTestId("quiz-v2-check"));
  await waitFor(() => expect(api.answer).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByTestId("quiz-v2-next"));
  expect(await screen.findByTestId("quiz-v2-summary")).toBeInTheDocument();
  expect(api.retrySet).not.toHaveBeenCalled();
});

// ── the summary, and the way out of it ──────────────────────────────────────

it("ends a quick review on the summary, like every other quiz", async () => {
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, entry: "quick_review", status: "completed" },
    items: [ITEM],
    resume_position: null,
    concepts: [],
  });
  api.complete.mockResolvedValue({
    session: { ...SESSION, entry: "quick_review", status: "completed" },
    score: { correct: 1, answered: 1, total: 1 },
    items: [ITEM],
  });
  viewSession("from=hub");
  expect(await screen.findByTestId("quiz-v2-summary")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-review-done")).toBeNull();
});

it("goes back to the plain Study hub, by the one way out in the top bar", async () => {
  // No `?after=`: the hub plays nothing for a finished quiz. It shows in
  // Recent Activity as an ordinary row, from the quiz history.
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "completed" },
    items: [ITEM],
    resume_position: null,
    concepts: [],
  });
  view("session=qs_1&from=hub");
  const summary = await screen.findByTestId("quiz-v2-summary");
  // Nothing left to keep: a plain link, with no dialog in the way.
  const exit = screen.getByTestId("quiz-v2-leave");
  expect(exit).toHaveAttribute("data-live", "false");
  expect(within(exit).getByRole("link", { name: "Back to Study Hub" })).toHaveAttribute("href", "/study");
  // One exit on the screen: the summary is given none of its own.
  expect(summary).toHaveAttribute("data-own-exit", "false");
});

it("goes back to the quiz home when the quiz was opened from nowhere else", async () => {
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "completed", course_id: "c1" },
    items: [ITEM],
    resume_position: null,
    concepts: [],
  });
  view("session=qs_1&course=c1");
  await screen.findByTestId("quiz-v2-summary");
  expect(
    within(screen.getByTestId("quiz-v2-leave")).getByRole("link", { name: "Back to Quiz" }),
  ).toHaveAttribute("href", "/quiz?course=c1");
});

// ── one frame for every state ───────────────────────────────────────────────

it("draws Opening, Building, the summary and the error in the same frame", async () => {
  const CONCEPTS = [{ concept_id: "n1", name: "Recursion", mastery: 0.3 }];
  // Opening: the session has not been read.
  api.fetchSession.mockReturnValue(new Promise(() => undefined));
  const opening = view("session=qs_1&from=hub");
  expect(screen.getByTestId("quiz-v2-root")).toHaveAttribute("data-screen", "opening");
  expect(screen.getByTestId("quiz-v2-opening")).toHaveAttribute("aria-busy", "true");
  expect(screen.getByTestId("quiz-v2-column")).toContainElement(screen.getByTestId("quiz-v2-opening"));
  expect(screen.getByRole("banner")).toContainElement(screen.getByTestId("quiz-v2-leave"));
  opening.unmount();

  // Building: live, so the way out asks first.
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "generating" },
    items: [],
    resume_position: null,
    concepts: CONCEPTS,
  });
  // The writing is still going: one step said, nothing written, no end.
  // With the file's default stream (a question and `ready` at once) the
  // generation finished within a few microtasks of the session being read,
  // so Building was on screen only between two renders and `findBy` saw it
  // or did not, by the timing of the run.
  api.follow.mockImplementation(() =>
    (async function* () {
      yield { event: "status", step: "read", detail: "" };
      await new Promise(() => undefined);
    })(),
  );
  const building = view("session=qs_1&from=hub");
  expect(await screen.findByTestId("quiz-v2-loading")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-root")).toHaveAttribute("data-screen", "loading");
  expect(screen.getByTestId("quiz-v2-title")).toHaveTextContent("Recursion");
  expect(screen.getByTestId("quiz-v2-column")).toContainElement(screen.getByTestId("quiz-v2-loading"));
  expect(screen.getByTestId("quiz-v2-leave")).toHaveAttribute("data-live", "true");
  fireEvent.click(within(screen.getByTestId("quiz-v2-leave")).getByRole("button"));
  expect(await screen.findByTestId("quiz-v2-leave-dialog")).toBeInTheDocument();
  building.unmount();

  // The error: the same bar and column, and a plain link out.
  api.fetchSession.mockRejectedValue(new Error("gone"));
  view("session=qs_1&from=hub");
  expect(await screen.findByTestId("quiz-v2-error")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-root")).toHaveAttribute("data-screen", "error");
  expect(screen.getByTestId("quiz-v2-column")).toContainElement(screen.getByTestId("quiz-v2-error"));
  expect(screen.getByTestId("quiz-v2-leave")).toHaveAttribute("data-live", "false");
  expect(screen.getAllByRole("banner")).toHaveLength(1);
});

it("hands the question screen the same title and way out", async () => {
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "in_progress" },
    items: [ITEM],
    resume_position: 0,
    concepts: [{ concept_id: "n1", name: "Recursion", mastery: 0.3 }],
  });
  view("session=qs_1&from=hub");
  const session = await screen.findByTestId("quiz-v2-session");
  expect(session).toHaveAttribute("data-title", "Recursion");
  expect(session).toHaveAttribute("data-exit", "Study Hub|/study");
  // The question screen draws the frame itself: not a second one around it.
  expect(screen.queryByTestId("quiz-v2-root")).toBeNull();
});

it("runs the same quiz again as a new session", async () => {
  api.fetchSession.mockResolvedValue({
    session: { ...SESSION, status: "completed" },
    items: [ITEM],
    resume_position: null,
    concepts: [],
  });
  view("session=qs_1&from=hub");
  fireEvent.click(await screen.findByTestId("quiz-v2-summary-again"));
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  expect(api.create.mock.calls[0][1]).toMatchObject({
    entry: SESSION.entry, length: SESSION.length, preset: SESSION.preset,
  });
});
