// @vitest-environment jsdom
/**
 * `/quiz`, the Quizzes page: what each start asks the server for, what each
 * thing a link can say does to the page, and what the page draws from the
 * student's quiz history.
 *
 * Two of these requests have already been bugs:
 *
 * - `?start=1` without a latch builds a SECOND quiz on a re-render, which
 *   costs a student one of the twenty sessions their day allows;
 * - the URL's `?from=` went straight into the session row, whose `entry`
 *   column is a CHECK constraint over a different vocabulary.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import React from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const push = vi.fn();
const replace = vi.fn();
const params = { value: new URLSearchParams() };
// One router object for the life of the file, as Next gives one for the
// life of a page.
const router = { push, replace };
vi.mock("next/navigation", () => ({
  useRouter: () => router,
  useSearchParams: () => params.value,
  usePathname: () => "/quiz",
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));
vi.mock("@/context/FlagsContext", () => ({ useFlag: () => "off", useFlagMap: () => ({ flags: {}, ready: true }) }));

const shell = vi.hoisted(() => ({
  state: { courses: [] as { course_id: string; course_code: string; course_name: string }[], ready: true, pick: (() => {}) as (id: string) => void },
}));
vi.mock("@/components/study/shell/useListShell", async () => {
  const { fakeShell } = await import("./testShell");
  return { useListShell: () => fakeShell(shell.state, params.value) };
});

const api = vi.hoisted(() => ({
  config: vi.fn(),
  setup: vi.fn(),
  reviews: vi.fn(),
  resume: vi.fn(),
  history: vi.fn(),
  create: vi.fn(),
  graph: vi.fn(),
}));
vi.mock("@/lib/quizV2/api", () => ({
  fetchQuizV2Config: (...a: unknown[]) => api.config(...a),
  fetchQuizV2Setup: (...a: unknown[]) => api.setup(...a),
  fetchQuizV2Reviews: (...a: unknown[]) => api.reviews(...a),
  fetchQuizV2Resume: (...a: unknown[]) => api.resume(...a),
  fetchQuizV2History: (...a: unknown[]) => api.history(...a),
  createQuizV2Session: (...a: unknown[]) => api.create(...a),
  createQuizV2SourceSet: vi.fn(),
  updateQuizV2SourceSet: vi.fn(),
}));
vi.mock("@/lib/api", () => ({
  getDocuments: vi.fn(() => Promise.resolve({ documents: [] })),
  getGraph: (...a: unknown[]) => api.graph(...a),
}));

import { ApiError } from "@/lib/apiError";
import { clearReadCache } from "@/lib/readCache";

import { CONFIG, COURSES, DUE, NOTHING_DUE, PLAIN_TILES, SETUP, TILES } from "../launcher/fixtures";
import { QuizzesPage } from "./QuizzesPage";

const view = (query = "") => {
  params.value = new URLSearchParams(query);
  return render(<QuizzesPage />);
};

/** The body of the one `POST /sessions`. */
const sent = () => api.create.mock.calls[0][1];

/** Open the setup dialog from the green block's Adjust. */
const adjust = async () => {
  fireEvent.click(await screen.findByTestId("quiz-v2-adjust"));
  return screen.findByTestId("quiz-v2-setup");
};

const choose = (key: string) => {
  fireEvent.click(screen.getByTestId("quiz-v2-subject"));
  fireEvent.click(screen.getByTestId(`quiz-v2-subject-option-${key}`));
};

const closeDialog = () => fireEvent.click(screen.getByRole("button", { name: "Close dialog" }));

const finished = (id: string, day: number, correct: number | null, concepts: unknown[] = [], extra = {}) => ({
  id,
  course_id: "c1",
  completed_at: new Date(2026, 10, day, 15).toISOString(),
  questions: 4,
  answered: correct === null ? null : 4,
  correct,
  concepts,
  ...extra,
});

beforeEach(() => {
  shell.state = { courses: [COURSES[0]], ready: true, pick: vi.fn() };
  api.config.mockResolvedValue(CONFIG);
  api.setup.mockResolvedValue(SETUP);
  api.reviews.mockResolvedValue(NOTHING_DUE);
  api.resume.mockResolvedValue({ session: null });
  api.history.mockResolvedValue({ sessions: [] });
  api.create.mockResolvedValue({ session_id: "qs_1", wanted: 12 });
  api.graph.mockResolvedValue({ nodes: [{ id: "n1", course_id: "c1" }, { id: "n9", course_id: "c2" }], edges: [] });
});

afterEach(() => {
  cleanup();
  clearReadCache();
  vi.clearAllMocks();
});

// ── the page ────────────────────────────────────────────────────────────────

it("is the Quizzes list page: its title, the course and how many were taken", async () => {
  api.history.mockResolvedValue({ sessions: [finished("qs_1", 13, 3), finished("qs_2", 26, 2)] });
  view();
  const home = await screen.findByTestId("quiz-v2-home");
  expect(within(home).getByRole("heading", { level: 1 })).toHaveTextContent("Quizzes");
  expect(await screen.findByTestId("study-list-meta")).toHaveTextContent(/^CS 111 · 2 taken$/);
  // The fake shell has no sidebar (as under hide_study), so no chevron to
  // Study; the chevron's target is the shell's own test (StudyListShell.test).
  expect(screen.queryByTestId("study-list-back")).toBeNull();
});

// ── the green block ─────────────────────────────────────────────────────────

it("proposes the whole course, and says what that quiz is", async () => {
  view();
  const block = await screen.findByTestId("quiz-v2-start-card");
  expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c1" });
  expect(block).toHaveTextContent("Next quiz · moves mastery");
  expect(within(block).getByRole("heading")).toHaveTextContent(/^Practice CS 111$/);
  // The twelve neediest on a Standard 12, here all four; the mix's name; the time.
  expect(screen.getByTestId("quiz-v2-start-summary")).toHaveTextContent(
    /^4 concepts that need the most work, 12 questions, best for next exam, about 14 min\.$/,
  );
  // Three chips, then the rest counted.
  const chips = within(block).getByRole("list", { name: "Concepts in this quiz" });
  expect(within(chips).getAllByRole("listitem").map((c) => c.textContent)).toEqual([
    "Hashing",
    "Recursion",
    "Loops",
    "+1 more",
  ]);
  expect(api.create).not.toHaveBeenCalled();
});

it("says the concepts have not been shown yet when none has been measured", async () => {
  api.setup.mockResolvedValue({ ...SETUP, concepts: TILES.map((t) => ({ ...t, mastery: 0 })) });
  view();
  expect(await screen.findByTestId("quiz-v2-start-summary")).toHaveTextContent(/^4 concepts you have not shown yet,/);
});

it("starts a whole-course quiz on the concepts that need the most work", async () => {
  // `concepts: []` would get the first three concepts of the graph, so the
  // page names them itself: neediest first.
  view();
  fireEvent.click(await screen.findByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  expect(sent()).toEqual({
    course_id: "c1",
    entry: "builder",
    length: "standard",
    preset: "ai_next_exam",
    types: ["mc", "short"],
    concepts: ["n4", "n1", "n2", "n3"],
    // The title reads what the quiz is for.
    purpose: "Whole course",
  });
  // Its own page, which comes back to the Quizzes page.
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith("/quiz/session/qs_1?from=builder&return=%2Fquiz%3Fcourse%3Dc1&course=c1"),
  );
});

it("says why it cannot start a course with no concepts", async () => {
  api.setup.mockResolvedValue({ ...SETUP, concepts: [] });
  view();
  expect(await screen.findByTestId("quiz-v2-start")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-start-why")).toHaveTextContent("no concepts yet");
});

// ── Adjust: the setup dialog ────────────────────────────────────────────────

it("opens the setup on Adjust: what the quiz is on, its length and style, Pick concepts, Copy an exam", async () => {
  view();
  const dialog = await adjust();
  expect(screen.getByRole("dialog")).toHaveAccessibleName("Adjust your quiz");
  for (const id of ["quiz-v2-subject", "quiz-v2-length", "quiz-v2-style", "quiz-v2-advanced-open", "quiz-v2-twin-open", "quiz-v2-setup-start", "quiz-v2-due-card"]) {
    expect(within(dialog).getByTestId(id)).toBeInTheDocument();
  }
  expect(screen.getByTestId("quiz-v2-length-standard")).toHaveAttribute("aria-checked", "true");
  const options = within(screen.getByTestId("quiz-v2-subject"))
    .getAllByRole("radio")
    .map((o) => o.getAttribute("data-testid"));
  expect(options).toEqual([
    "quiz-v2-subject-option-course",
    "quiz-v2-subject-option-exam:Midterm 1",
    "quiz-v2-subject-option-exam:Final",
  ]);
});

it("changes the proposal from the setup, and the green block starts what it now says", async () => {
  view();
  await adjust();
  choose("exam:Midterm 1");
  expect(screen.getByTestId("quiz-v2-setup-summary")).toHaveTextContent(/^2 concepts/);
  closeDialog();
  const block = screen.getByTestId("quiz-v2-start-card");
  expect(within(block).getByRole("heading")).toHaveTextContent(/^Practice for Midterm 1$/);
  expect(screen.getByTestId("quiz-v2-start-summary")).toHaveTextContent(/^2 concepts on Midterm 1, 12 questions/);
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent()).toMatchObject({ concepts: ["n1", "n2"], preset: "ai_next_exam", length: "standard", purpose: "Midterm 1" });
});

it("starts from inside the setup, with no more concepts than the quiz has questions", async () => {
  const many = Array.from({ length: 8 }, (_, i) => ({ ...TILES[0], concept_id: `m${i}`, name: `Concept ${i}`, need: i }));
  api.setup.mockResolvedValue({ ...SETUP, concepts: many });
  view();
  await adjust();
  fireEvent.click(screen.getByTestId("quiz-v2-length-quick"));
  fireEvent.click(screen.getByTestId("quiz-v2-style-option-learn"));
  fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent()).toMatchObject({ length: "quick", preset: "learn", types: ["short"], concepts: ["m7", "m6", "m5", "m4", "m3"] });
});

it("starts a course with no exam on the generic exam mix", async () => {
  // "Best for next exam" needs an exam to be best for.
  api.setup.mockResolvedValue({ ...SETUP, concepts: PLAIN_TILES });
  view();
  fireEvent.click(await screen.findByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent()).toMatchObject({ preset: "exam_style", types: ["mc"] });
});

it("goes from the setup to the Advanced panel, and Cancel comes back to the setup", async () => {
  view();
  await adjust();
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-open"));
  expect(screen.getByRole("dialog")).toHaveAccessibleName("Pick concepts");
  expect(screen.queryByTestId("quiz-v2-setup")).toBeNull();
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-cancel"));
  expect(await screen.findByTestId("quiz-v2-setup")).toBeInTheDocument();
  fireEvent.click(screen.getByTestId("quiz-v2-twin-open"));
  expect(screen.getByRole("dialog")).toHaveAccessibleName("Copy an exam's format");
});

// ── review what's due ───────────────────────────────────────────────────────

it("says what is due in the setup and starts a quick review of it", async () => {
  api.reviews.mockResolvedValue(DUE);
  view();
  await adjust();
  expect(await screen.findByTestId("quiz-v2-due-meta")).toHaveTextContent("4 questions");
  expect(screen.getByTestId("quiz-v2-due-backlog")).toHaveTextContent("2 of 6 concepts due");
  expect(api.reviews).toHaveBeenCalledWith("u1", { courseId: "c1" });
  fireEvent.click(screen.getByTestId("quiz-v2-due-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  // An ordinary session: the due concepts, short, and where it came from.
  expect(sent()).toEqual({
    course_id: "c1",
    entry: "quick_review",
    length: "quick",
    preset: "ai_next_exam",
    types: ["mc", "short"],
    concepts: ["n2", "n1"],
    purpose: "Review of concepts due",
  });
});

it("says so once when nothing is due, and keeps working when the due read fails", async () => {
  api.reviews.mockRejectedValue(new Error("down"));
  view();
  await adjust();
  expect(await screen.findByTestId("quiz-v2-due-none")).toHaveTextContent("All caught up");
  expect(screen.queryByTestId("quiz-v2-due-start")).toBeNull();
  expect(screen.getByTestId("quiz-v2-setup-start")).toBeEnabled();
  expect(screen.queryByTestId("quiz-v2-error")).toBeNull();
});

it("opens on the due card for ?reviews=1, and starts nothing", async () => {
  api.reviews.mockResolvedValue(DUE);
  view("reviews=1&from=hub");
  const card = await screen.findByTestId("quiz-v2-due-card");
  expect(screen.getByTestId("quiz-v2-setup")).toContainElement(card);
  await waitFor(() => expect(card).toHaveFocus());
  expect(api.create).not.toHaveBeenCalled();
});

// ── Your scores and Past quizzes ────────────────────────────────────────────

const concept = (id: string, name: string, before: number | null, after: number | null) => ({
  concept_id: id, name, before, after, answered: 2, correct: 1,
});

it("charts the last three scores, oldest first, with their average and its direction", async () => {
  api.history.mockResolvedValue({
    sessions: [finished("qs_4", 30, 1), finished("qs_3", 26, 2), finished("qs_2", 13, 3), finished("qs_1", 2, 4)],
  });
  view();
  const tile = await screen.findByTestId("quiz-v2-scores");
  await within(tile).findByText("Last 3 quizzes");
  const bars = within(tile).getByRole("list", { name: "Your scores" });
  expect(within(bars).getAllByRole("listitem").map((b) => b.textContent)).toEqual([
    "75%Nov 13: 75%",
    "50%Nov 26: 50%",
    "25%Nov 30: 25%",
  ]);
  expect(tile).toHaveTextContent("Average 50% · down over your last three");
});

it("says there are no scores yet, and no quizzes yet, for a new student", async () => {
  view();
  expect(await screen.findByTestId("quiz-v2-scores-empty")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-history-empty")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-build")).toHaveTextContent("Build a quiz from chosen concepts");
});

it("lists each finished quiz: its score, what and when, the mastery it moved, and its answers", async () => {
  api.history.mockResolvedValue({
    sessions: [
      finished("qs_7", 24, 3, [concept("n1", "Recursion", 0.2, 0.26), concept("n2", "Loops", 0.5, 0.56)], { title: "Recursion quiz" }),
      finished("qs_6", 20, 1, [concept("n3", "Graphs", 0.8, 0.76)]),
      finished("qs_5", 18, null),
    ],
  });
  view();
  const row = await screen.findByTestId("quiz-v2-history-row-qs_7");
  expect(row).toHaveTextContent(/^75%Score 75%Recursion quizRecursion \+1 more · Nov 24\+6% masteryReview answers$/);
  expect(screen.getByTestId("quiz-v2-history-score-qs_7")).toHaveTextContent("75%");
  expect(screen.getByTestId("quiz-v2-history-review-qs_7")).toHaveAttribute(
    "href",
    "/quiz/session/qs_7?from=builder&return=%2Fquiz%3Fcourse%3Dc1",
  );
  // Titled by its concepts already, so the line under it says how long it was.
  expect(screen.getByTestId("quiz-v2-history-row-qs_6")).toHaveTextContent(/Graphs4 questions · Nov 20−4% mastery/);
  // A quiz that kept no score shows none, and one that moved nothing no chip.
  expect(screen.queryByTestId("quiz-v2-history-score-qs_5")).toBeNull();
  expect(screen.getByTestId("quiz-v2-history-row-qs_5")).not.toHaveTextContent("mastery");
  expect(api.history).toHaveBeenCalledWith("u1", { courseId: "c1", limit: 20 });
});

it("sorts the list from its menu", async () => {
  api.history.mockResolvedValue({ sessions: [finished("qs_2", 26, 1), finished("qs_1", 13, 4)] });
  view();
  const sort = await screen.findByTestId("quiz-v2-history-sort");
  expect(sort).toHaveTextContent("Most recent");
  const rows = () =>
    within(screen.getByRole("list", { name: "Past quizzes" }))
      .getAllByRole("listitem")
      .map((li) => li.getAttribute("data-testid"))
      .filter(Boolean);
  expect(rows()).toEqual(["quiz-v2-history-row-qs_2", "quiz-v2-history-row-qs_1"]);
  fireEvent.keyDown(sort, { key: "Enter" });
  fireEvent.click(await screen.findByTestId("quiz-v2-history-sort-best"));
  await waitFor(() => expect(rows()).toEqual(["quiz-v2-history-row-qs_1", "quiz-v2-history-row-qs_2"]));
});

it("offers the quiz left unfinished, back into it", async () => {
  api.resume.mockResolvedValue({
    session: { id: "qs_9" },
    progress: { answered: 3, total: 12 },
    concepts: [{ concept_id: "n1", name: "Recursion" }, { concept_id: "n2", name: "Loops" }],
  });
  view();
  const card = await screen.findByTestId("quiz-v2-resume-card");
  expect(screen.getByTestId("quiz-v2-resume-title")).toHaveTextContent("Recursion · Loops quiz");
  expect(screen.getByTestId("quiz-v2-resume-progress")).toHaveTextContent("Question 4 of 12");
  fireEvent.click(within(card).getByRole("button"));
  expect(push).toHaveBeenCalledWith("/quiz/session/qs_9?from=builder&return=%2Fquiz%3Fcourse%3Dc1");
});

it("keeps the page working when the history read fails", async () => {
  api.history.mockRejectedValue(new Error("down"));
  api.resume.mockRejectedValue(new Error("down"));
  view();
  expect(await screen.findByTestId("quiz-v2-history-empty")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-start")).toBeEnabled();
});

it("opens the Advanced panel on its concept picker from the list's last row", async () => {
  view();
  fireEvent.click(await screen.findByTestId("quiz-v2-build"));
  expect(screen.getByRole("dialog")).toHaveAccessibleName("Pick concepts");
  // Opened from the page, so Cancel goes back to the page.
  fireEvent.click(screen.getByTestId("quiz-v2-advanced-cancel"));
  expect(screen.queryByRole("dialog")).toBeNull();
});

// ── what a link can say ─────────────────────────────────────────────────────

it("opens on the concept a link named, in its own course, and starts on it", async () => {
  // A concept link carries no course: the concept says which one.
  view("concept=n1&from=tree");
  const block = await screen.findByTestId("quiz-v2-start-card");
  expect(within(block).getByRole("heading")).toHaveTextContent(/^Practice Recursion$/);
  expect(screen.getByTestId("quiz-v2-start-summary")).toHaveTextContent(/^The concept you picked,/);
  expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c1" });
  expect(shell.state.pick).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent()).toMatchObject({ concepts: ["n1"], course_id: "c1", entry: "tree" });
});

it("moves to the course a linked concept is in before reading anything", async () => {
  shell.state = { ...shell.state, courses: COURSES };
  view("concept=n9&from=tree");
  await waitFor(() => expect(shell.state.pick).toHaveBeenCalledWith("c2"));
  expect(api.setup).not.toHaveBeenCalled();
});

it("reads every course for a linked concept no course of the term holds", async () => {
  view("concept=zz&from=tree");
  await screen.findByTestId("quiz-v2-start-card");
  expect(api.setup).toHaveBeenCalledWith("u1", { courseId: null });
});

it("names several linked concepts, in the link's order", async () => {
  view("course=c1&concepts=n2,n1");
  expect(await screen.findByTestId("quiz-v2-start-card")).toHaveTextContent("Practice Loops · Recursion");
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent().concepts).toEqual(["n2", "n1"]);
});

it("opens the quiz on arrival for ?start=1, and goes to its page", async () => {
  view("course=c1&concept=n1&start=1&from=link&return=%2Fstudy");
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/quiz/session/qs_1?from=link&return=%2Fstudy&course=c1"));
  // `?from=link&return=/study` is the hub. `quiz_v2_sessions.entry` is a
  // CHECK over eight values, and "link" is not one of them.
  expect(sent()).toMatchObject({ concepts: ["n1"], entry: "hub_up_next" });
  // Nothing of the page is drawn on the way.
  expect(screen.queryByTestId("quiz-v2-start-card")).toBeNull();
  expect(screen.getByTestId("quiz-v2-opening")).toBeInTheDocument();
});

it("opens one quiz for one link, however often it re-renders", async () => {
  // A generation is one of the twenty sessions a student's day allows
  // (§6.7), so a second one is not a wasted request: it is a spent slot.
  const { rerender } = view("course=c1&concept=n1&start=1");
  rerender(<QuizzesPage />);
  rerender(<QuizzesPage />);
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  rerender(<QuizzesPage />);
  expect(api.create).toHaveBeenCalledTimes(1);
});

it("shows the page when ?start=1 has nothing to start", async () => {
  api.setup.mockResolvedValue({ ...SETUP, concepts: [] });
  view("start=1");
  expect(await screen.findByTestId("quiz-v2-start-card")).toBeInTheDocument();
  expect(api.create).not.toHaveBeenCalled();
});

it("opens on the course a link named, and follows the sidebar's course", async () => {
  shell.state = { ...shell.state, courses: COURSES };
  const { rerender } = view("course=c2");
  await screen.findByTestId("quiz-v2-start-card");
  expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c2" });
  expect(api.history).toHaveBeenCalledWith("u1", { courseId: "c2", limit: 20 });
  // The sidebar's picker rewrites `?course=`.
  params.value = new URLSearchParams("course=c1");
  rerender(<QuizzesPage />);
  await waitFor(() => expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c1" }));
  fireEvent.click(await screen.findByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent().course_id).toBe("c1");
});

it("waits for the course list before reading anything", async () => {
  shell.state = { ...shell.state, ready: false };
  const { rerender } = view();
  expect(screen.getByTestId("quiz-v2-home-loading")).toHaveAttribute("aria-busy", "true");
  expect(api.setup).not.toHaveBeenCalled();
  shell.state = { ...shell.state, ready: true };
  rerender(<QuizzesPage />);
  await screen.findByTestId("quiz-v2-start-card");
  expect(api.setup).toHaveBeenCalledTimes(1);
  expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c1" });
});

it("leaves the way back to Study to the chevron, and keeps it for the quiz", async () => {
  view("from=hub");
  await screen.findByTestId("quiz-v2-start-card");
  expect(screen.queryByTestId("back-link")).toBeNull();
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/quiz/session/qs_1?from=hub&course=c1"));
});

it("offers a way back a link named that is not Study, and says Back when it has no name", async () => {
  view("from=link&return=%2Fnotetaker");
  await screen.findByTestId("quiz-v2-start-card");
  expect(screen.getByTestId("back-link")).toHaveAttribute("href", "/notetaker");
  expect(screen.getByTestId("back-link")).toHaveTextContent(/^Back$/);
});

// ── failures ────────────────────────────────────────────────────────────────

it("offers the same quiz again when the request never arrived", async () => {
  // A thrown fetch is the network, not the pipeline, and the rate-limit
  // slot was never spent, so offering a retry is honest.
  api.create.mockRejectedValueOnce(new Error("offline"));
  view();
  await adjust();
  choose("exam:Final");
  fireEvent.click(screen.getByTestId("quiz-v2-setup-start"));
  expect(await screen.findByTestId("quiz-v2-error")).toBeInTheDocument();
  // The failure stands alone: the dialog is not left open over it.
  expect(screen.queryByRole("dialog")).toBeNull();
  fireEvent.click(screen.getByTestId("quiz-v2-error-retry"));
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(2));
  expect(api.create.mock.calls[1][1]).toEqual(api.create.mock.calls[0][1]);
  expect(api.create.mock.calls[1][1].concepts).toEqual(["n2", "n3"]);
  await waitFor(() => expect(replace).toHaveBeenCalled());
});

it("does not offer a retry on the day's budget, and keeps what was chosen", async () => {
  // §6.7: retrying inside the window fails the same way.
  api.create.mockRejectedValue(new ApiError("slow down", 429, { code: "QUIZ_V2_RATE_LIMITED" }));
  view();
  await adjust();
  choose("exam:Final");
  closeDialog();
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  const alert = await screen.findByTestId("quiz-v2-error");
  expect(alert).toHaveAttribute("data-code", "QUIZ_V2_RATE_LIMITED");
  expect(screen.queryByTestId("quiz-v2-error-retry")).toBeNull();
  // The way out is back to the page, as the student left it.
  fireEvent.click(screen.getByTestId("quiz-v2-error-setup"));
  expect(screen.queryByTestId("quiz-v2-error")).toBeNull();
  expect(screen.getByTestId("quiz-v2-start-card")).toHaveTextContent("Practice for Final");
  expect(screen.getByTestId("quiz-v2-start")).toBeEnabled();
});

it("shows the failure, not a blank page, when ?start=1 cannot open a quiz", async () => {
  api.create.mockRejectedValue(new Error("offline"));
  view("course=c1&concept=n1&start=1");
  expect(await screen.findByTestId("quiz-v2-error")).toBeInTheDocument();
  expect(screen.queryByTestId("quiz-v2-opening")).toBeNull();
});

it("waits for the config rather than calling it a failure", async () => {
  let release: (cfg: unknown) => void = () => {};
  api.config.mockReturnValue(
    new Promise((resolve) => {
      release = resolve;
    }),
  );
  view();
  expect(screen.queryByTestId("quiz-v2-error")).toBeNull();
  expect(screen.getByTestId("quiz-v2-home-loading")).toBeInTheDocument();
  release(CONFIG);
  expect(await screen.findByTestId("quiz-v2-start-card")).toBeInTheDocument();
});

it("says the page could not load, and reads it again on Try again", async () => {
  api.config.mockRejectedValueOnce(new Error("offline"));
  view();
  const alert = await screen.findByTestId("quiz-v2-error");
  expect(alert).toHaveAttribute("data-code", "QUIZ_V2_SETUP_UNAVAILABLE");
  fireEvent.click(screen.getByTestId("quiz-v2-error-retry"));
  expect(await screen.findByTestId("quiz-v2-start-card")).toBeInTheDocument();
});
