// @vitest-environment jsdom
/**
 * Quiz v2's one stateful component (Phase 3 step 17; spec §9.1, §9.6).
 *
 * Everything below `QuizV2Screen` is presentational and already tested
 * without a network. What is left — and what nothing else covers — is the
 * GLUE: which screen the URL and the machine add up to, and the handful of
 * requests whose timing is a correctness question rather than a detail.
 *
 * Three of those have already been bugs:
 *
 * - generation used to start the session the moment it finished, so §9.1's
 *   preview never appeared and a student was being measured before they
 *   agreed to anything;
 * - `?start=1` without a latch builds a SECOND quiz on a re-render, which
 *   costs a student one of the twenty sessions their day allows;
 * - the screen passed the URL's `?from=` straight into the session row,
 *   whose `entry` column is a CHECK constraint over a different vocabulary.
 *
 * The screens themselves are stubbed to their testids: this is about which
 * one renders and what was called, not about what they look like.
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const push = vi.fn();
const params = { value: new URLSearchParams() };
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  useSearchParams: () => params.value,
}));

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));

const api = vi.hoisted(() => ({
  fetchConfig: vi.fn(),
  fetchSetup: vi.fn(),
  fetchSession: vi.fn(),
  startSession: vi.fn(),
  generate: vi.fn(),
  abandon: vi.fn(),
  complete: vi.fn(),
}));

vi.mock("@/lib/quizV2/api", () => ({
  fetchQuizV2Config: (...a: unknown[]) => api.fetchConfig(...a),
  fetchQuizV2Setup: (...a: unknown[]) => api.fetchSetup(...a),
  fetchQuizV2Session: (...a: unknown[]) => api.fetchSession(...a),
  startQuizV2Session: (...a: unknown[]) => api.startSession(...a),
  abandonQuizV2Session: (...a: unknown[]) => api.abandon(...a),
  completeQuizV2Session: (...a: unknown[]) => api.complete(...a),
  generateQuizV2Session: (...a: unknown[]) => api.generate(...a),
  answerQuizV2Item: vi.fn(),
  fetchQuizV2Hint: vi.fn(),
  newClientRequestId: () => "req_1",
  reportQuizV2Item: vi.fn(),
  selfAssessQuizV2Item: vi.fn(),
  skipQuizV2Item: vi.fn(),
}));

// The screens, as their testids. Which one rendered is the whole question.
// The Builder also gets its two ways out, because which screen follows a
// pick is this file's question, not the Builder's.
vi.mock("./builder/QuizV2Builder", () => ({
  QuizV2Builder: ({
    selected,
    onSelected,
    onSetUp,
  }: {
    selected: string[];
    onSelected: (update: (cur: string[]) => string[]) => void;
    onSetUp: () => void;
  }) => (
    <div data-testid="quiz-v2-builder">
      <button type="button" data-testid="builder-pick" onClick={() => onSelected((cur) => [...cur, `n${cur.length + 1}`])}>
        pick
      </button>
      <output data-testid="builder-picked">{selected.join(",")}</output>
      <button type="button" data-testid="builder-set-up" onClick={onSetUp}>
        set up
      </button>
    </div>
  ),
}));
vi.mock("./QuizV2Setup", () => ({
  QuizV2Setup: () => <div data-testid="quiz-v2-setup" />,
  CUSTOM: "custom",
}));
vi.mock("./QuizV2Loading", () => ({
  QuizV2Loading: () => <div data-testid="quiz-v2-loading" />,
}));
vi.mock("./QuizV2Preview", () => ({
  QuizV2Preview: () => <div data-testid="quiz-v2-session-preview" />,
}));
vi.mock("./QuizV2Session", () => ({
  // The stub keeps Leave, because the screen owns what Leave DOES and the
  // session only owns the button.
  QuizV2Session: ({ onLeave }: { onLeave?: () => void }) => (
    <div data-testid="quiz-v2-session">
      <button type="button" data-testid="quiz-v2-leave" onClick={onLeave}>
        Leave
      </button>
    </div>
  ),
}));
vi.mock("./QuizV2Summary", () => ({
  QuizV2Summary: () => <div data-testid="quiz-v2-summary" />,
}));
vi.mock("./QuizV2States", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
}));

import { QuizV2Screen } from "./QuizV2Screen";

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

/** A generation that reaches `ready` with no drama. */
function readyStream() {
  return (async function* () {
    yield { event: "status", step: "read", detail: "" };
    yield { event: "ready", session_id: "qs_1", items: 1, short: false };
  })();
}

const view = (query = "") => {
  params.value = new URLSearchParams(query);
  return render(<QuizV2Screen />);
};

beforeEach(() => {
  api.fetchConfig.mockResolvedValue(CONFIG);
  api.fetchSetup.mockResolvedValue({ concepts: [], presets: [], lengths: [] });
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
  api.generate.mockImplementation(() => readyStream());
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ── which screen (§9.1) ─────────────────────────────────────────────────────

it("opens on the Builder when nothing was asked for", async () => {
  // /quiz with nothing in hand is a student who has not chosen yet.
  view();
  expect(await screen.findByTestId("quiz-v2-builder")).toBeInTheDocument();
});

it("opens on Setup when the link named a concept", async () => {
  // They already browsed somewhere else; making them browse again would be
  // the app asking them to repeat themselves.
  view("concept=n1&from=tree");
  expect(await screen.findByTestId("quiz-v2-setup")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-builder")).toBeNull();
});

it("stays on the Builder while the student picks, and leaves when they say", async () => {
  // The first pick used to open Setup by itself: with nothing said yet, a
  // concept in hand read as "arrived with one". The tray, and every pick
  // after the first, were unreachable from /quiz.
  view();
  fireEvent.click(await screen.findByTestId("builder-pick"));
  expect(screen.getByTestId("quiz-v2-builder")).toBeInTheDocument();
  expect(screen.getByTestId("builder-picked")).toHaveTextContent("n1");
  fireEvent.click(screen.getByTestId("builder-pick"));
  expect(screen.getByTestId("builder-picked")).toHaveTextContent("n1,n2");
  expect(screen.queryByTestId("quiz-v2-setup")).toBeNull();

  fireEvent.click(screen.getByTestId("builder-set-up"));
  expect(await screen.findByTestId("quiz-v2-setup")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-builder")).toBeNull();
});

// ── generation stops at the preview (§9.1) ──────────────────────────────────

it("lands on the preview rather than starting the session itself", async () => {
  view("concept=n1&start=1");
  expect(await screen.findByTestId("quiz-v2-session-preview")).toBeInTheDocument();
  // The clock belongs to the student's confirmation, not to the pipeline.
  expect(api.startSession).not.toHaveBeenCalled();
});

it("shows the loading screen while a generation is in flight", async () => {
  // Initialised rather than null: assigning inside the executor is
  // invisible to TypeScript's flow analysis, which then narrows it away.
  let release: () => void = () => {};
  api.generate.mockImplementation(() =>
    (async function* () {
      await new Promise<void>((r) => {
        release = r;
      });
      yield { event: "ready", session_id: "qs_1", items: 1, short: false };
    })(),
  );
  view("concept=n1&start=1");
  expect(await screen.findByTestId("quiz-v2-loading")).toBeInTheDocument();
  release();
});

it("builds one quiz for one link, however often it re-renders", async () => {
  // A generation is one of the twenty sessions a student's day allows
  // (§6.7), so a second one is not a wasted request — it is a spent slot.
  const { rerender } = view("concept=n1&start=1");
  rerender(<QuizV2Screen />);
  rerender(<QuizV2Screen />);
  await waitFor(() => expect(api.generate).toHaveBeenCalledTimes(1));
});

it("never auto-starts without being asked", async () => {
  view("concept=n1");
  expect(await screen.findByTestId("quiz-v2-setup")).toBeInTheDocument();
  expect(api.generate).not.toHaveBeenCalled();
});

// ── what the session row is told (§3.1) ─────────────────────────────────────

it("sends an entry the column actually allows", async () => {
  // `?from=link&return=/study` is the hub. `quiz_v2_sessions.entry` is a
  // CHECK over eight values, and "link" is not one of them: sending it
  // fails the INSERT, so the student gets no quiz at all.
  view("concept=n1&from=link&return=%2Fstudy&start=1");
  await waitFor(() => expect(api.generate).toHaveBeenCalled());
  expect(api.generate.mock.calls[0][1]).toMatchObject({ entry: "hub_up_next" });
});

it("asks for the concepts the link named", async () => {
  view("concepts=n1,n2&start=1");
  await waitFor(() => expect(api.generate).toHaveBeenCalled());
  expect(api.generate.mock.calls[0][1].concepts).toEqual(["n1", "n2"]);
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
  expect(api.generate).not.toHaveBeenCalled();
});

it("says so rather than hanging when the session is gone", async () => {
  api.fetchSession.mockRejectedValue(new Error("404"));
  view("session=qs_gone&from=hub");
  expect(await screen.findByTestId("quiz-v2-error")).toBeInTheDocument();
});

// ── failures ────────────────────────────────────────────────────────────────

it("treats a thrown generation as retryable", async () => {
  // A thrown fetch is the network, not the pipeline — and the rate-limit
  // slot was never spent, so offering a retry is honest.
  api.generate.mockImplementation(() => {
    throw new Error("offline");
  });
  view("concept=n1&start=1");
  // Wait for the attempt, not just for the clock: the error lands a
  // microtask after the throw, and asserting before the generation has
  // even been tried would pass for the wrong reason on a slow machine.
  await waitFor(() => expect(api.generate).toHaveBeenCalled());
  expect(await screen.findByTestId("quiz-v2-error")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-error-retry")).toBeInTheDocument();
});

it("shows an error screen when Setup cannot even be drawn", async () => {
  // A picker with no config is a screen a student cannot use.
  api.fetchConfig.mockRejectedValue(new Error("down"));
  view("concept=n1");
  expect(await screen.findByTestId("quiz-v2-error")).toBeInTheDocument();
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

// ── the config, before it has answered ──────────────────────────────────────

it("waits for the config rather than saying the quiz is missing", async () => {
  // The bug this pins: `config === null` means BOTH "still loading" and
  // "the fetch failed", and the screen read both as failure. So the first
  // thing every student saw on /quiz was "We couldn't find that quiz. It
  // may have been removed." — about a quiz they had not asked for, with no
  // way out but the button that reloads the page.
  let release: (cfg: unknown) => void = () => {};
  api.fetchConfig.mockReturnValue(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  view();

  expect(screen.queryByTestId("quiz-v2-error")).toBeNull();
  expect(screen.getByTestId("quiz-v2-setup-loading")).toBeInTheDocument();

  release(CONFIG);
  expect(await screen.findByTestId("quiz-v2-builder")).toBeInTheDocument();
});

it("says the BUILDER could not load when the config fetch fails", async () => {
  // A failure here is worth a screen — just not that one. "We couldn't
  // find that quiz" is a sentence about a quiz; this is the picker.
  api.fetchConfig.mockRejectedValue(new Error("offline"));
  view();

  const alert = await screen.findByTestId("quiz-v2-error");
  expect(alert).toHaveAttribute("data-code", "QUIZ_V2_SETUP_UNAVAILABLE");
  expect(screen.getByTestId("quiz-v2-error-retry")).toBeInTheDocument();
});
