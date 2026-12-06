// @vitest-environment jsdom
/**
 * The Study hub's "Resume quiz" card (Phase 3 step 12; spec §9.6).
 *
 * The rail belongs to the Study hub, not to Quiz. So the rule these tests
 * exist to hold is a negative one: when there is nothing to offer — no
 * flag, no session, a failed request, a session with no items — this
 * renders NOTHING. Not an empty card, not a spinner, not a skeleton. A quiz
 * feature that leaves a broken box on the Study hub has made somebody
 * else's screen worse to solve a problem only quiz has.
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const flag = vi.fn((_key: string) => "on");
vi.mock("@/context/FlagsContext", () => ({ useFlag: (key: string) => flag(key) }));

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));

const fetchResume = vi.fn();
vi.mock("@/lib/quizV2/api", () => ({
  fetchQuizV2Resume: (...args: unknown[]) => fetchResume(...args),
}));

import { QuizV2ResumeRail, pausedAt, pausedLabel } from "./QuizV2ResumeRail";

const SESSION = {
  id: "qs_1",
  entry: "hub",
  status: "abandoned",
  length: "standard",
  preset: "learn",
  types: [],
  stopwatch_on: true,
  elapsed_ms: 0,
  budget_ms: 0,
  abandoned_at: "2026-12-04T10:00:00Z",
};

const NOW = Date.parse("2026-12-04T12:00:00Z");

const resumable = (over: Record<string, unknown> = {}) => ({
  session: SESSION,
  progress: { answered: 4, total: 12 },
  concepts: [{ concept_id: "n1", name: "Cell Division", mastery: 0.3 }],
  ...over,
});

beforeEach(() => {
  flag.mockReturnValue("on");
  fetchResume.mockResolvedValue(resumable());
});

afterEach(() => {
  cleanup();
  push.mockClear();
  fetchResume.mockClear();
});

// ── what it offers ──────────────────────────────────────────────────────────

it("offers the session back, named and placed", async () => {
  render(<QuizV2ResumeRail courseId="c1" now={NOW} />);
  expect(await screen.findByTestId("quiz-v2-resume-card")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-resume-card")).toHaveTextContent("Cell Division");
  expect(screen.getByTestId("quiz-v2-resume-progress")).toHaveTextContent("Question 5 of 12");
});

it("says when they stopped", async () => {
  render(<QuizV2ResumeRail courseId="c1" now={NOW} />);
  expect(await screen.findByTestId("quiz-v2-resume-progress")).toHaveTextContent(
    "Paused 2 hours ago",
  );
});

it("walks back into that session rather than offering a new one", async () => {
  // §9.6: `?session=` is a resume. Sending them to Setup would quietly
  // throw away the questions they already answered.
  render(<QuizV2ResumeRail courseId="c1" now={NOW} />);
  (await screen.findByTestId("quiz-v2-resume")).click();
  expect(push).toHaveBeenCalledWith("/quiz?session=qs_1&from=hub");
});

it("asks only for this course's session", async () => {
  render(<QuizV2ResumeRail courseId="c1" now={NOW} />);
  await waitFor(() => expect(fetchResume).toHaveBeenCalledWith("u1", "c1"));
});

// ── when it must render nothing ─────────────────────────────────────────────

it("renders nothing when the flag is off", () => {
  flag.mockReturnValue("off");
  const { container } = render(<QuizV2ResumeRail courseId="c1" now={NOW} />);
  expect(container).toBeEmptyDOMElement();
  expect(fetchResume).not.toHaveBeenCalled();
});

it("renders nothing when there is no session to resume", async () => {
  fetchResume.mockResolvedValue({ session: null });
  const { container } = render(<QuizV2ResumeRail courseId="c1" now={NOW} />);
  await waitFor(() => expect(fetchResume).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it("renders nothing when the request fails", async () => {
  // The hub is not ours to break.
  fetchResume.mockRejectedValue(new Error("offline"));
  const { container } = render(<QuizV2ResumeRail courseId="c1" now={NOW} />);
  await waitFor(() => expect(fetchResume).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it("renders nothing for a session with no items", async () => {
  // "Question 1 of 0" is a card that cannot be true.
  fetchResume.mockResolvedValue(resumable({ progress: { answered: 0, total: 0 } }));
  const { container } = render(<QuizV2ResumeRail courseId="c1" now={NOW} />);
  await waitFor(() => expect(fetchResume).toHaveBeenCalled());
  expect(container).toBeEmptyDOMElement();
});

it("clears the card without abandoning the quiz behind it", async () => {
  // Discard is a dismissal: the session stays resumable from history and
  // expires on its own, so an accidental click costs nothing.
  render(<QuizV2ResumeRail courseId="c1" now={NOW} />);
  (await screen.findByTestId("quiz-v2-resume-discard")).click();
  await waitFor(() => expect(screen.queryByTestId("quiz-v2-resume-card")).toBeNull());
  expect(push).not.toHaveBeenCalled();
});

// ── how long ago ────────────────────────────────────────────────────────────

it("counts in the unit that reads naturally", () => {
  const at = "2026-12-04T12:00:00Z";
  const from = (ms: number) => pausedLabel(at, Date.parse(at) + ms);
  expect(from(5 * 60_000)).toBe("Paused 5 minutes ago");
  expect(from(60 * 60_000)).toBe("Paused 1 hour ago");
  expect(from(5 * 3600_000)).toBe("Paused 5 hours ago");
  expect(from(3 * 86_400_000)).toBe("Paused 3 days ago");
});

it("never says zero minutes", () => {
  // A session paused forty seconds ago was paused a moment ago, and
  // "Paused 0 minutes ago" reads as a bug.
  const at = "2026-12-04T12:00:00Z";
  expect(pausedLabel(at, Date.parse(at) + 40_000)).toBe("Paused 1 minute ago");
});

it("says nothing rather than something wrong", () => {
  // A clock that disagrees with the server would otherwise print "Paused
  // -3 hours ago" on the hub.
  expect(pausedLabel(null, NOW)).toBeNull();
  expect(pausedLabel("not a date", NOW)).toBeNull();
  expect(pausedLabel("2026-12-04T13:00:00Z", NOW)).toBeNull();
});

it("prefers when they left over when they started", () => {
  expect(pausedAt({ ...SESSION, started_at: "2026-12-01T00:00:00Z" } as never)).toBe(
    "2026-12-04T10:00:00Z",
  );
  expect(pausedAt({ ...SESSION, abandoned_at: null } as never)).toBeNull();
});
