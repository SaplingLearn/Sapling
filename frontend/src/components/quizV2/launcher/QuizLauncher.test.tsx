// @vitest-environment jsdom
/**
 * `/quiz`, the quiz home: what each button asks the server for, and what
 * each thing a link can say does to the page.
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
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1" }) }));
vi.mock("@/context/FlagsContext", () => ({ useFlag: () => "off", useFlagMap: () => ({ flags: {}, ready: true }) }));

const term = vi.hoisted(() => ({
  value: { courses: [] as unknown[], enrolled: [] as unknown[], ready: true, failed: false },
}));
vi.mock("../../studyGuide/home/useTermCourses", () => ({ useTermCourses: () => term.value }));
vi.mock("../../study/CoursePicker", () => ({
  ALL_COURSES: "all",
  CoursePicker: ({
    courses,
    value,
    onChange,
    allLabel,
  }: {
    courses: { course_id: string; course_code: string }[];
    value: string;
    onChange: (id: string) => void;
    allLabel?: string;
  }) => (
    <select data-testid="course-picker" value={value} onChange={(e) => onChange(e.target.value)}>
      {allLabel && <option value="all">{allLabel}</option>}
      {courses.map((c) => (
        <option key={c.course_id} value={c.course_id}>
          {c.course_code}
        </option>
      ))}
    </select>
  ),
}));

const api = vi.hoisted(() => ({
  config: vi.fn(),
  setup: vi.fn(),
  reviews: vi.fn(),
  resume: vi.fn(),
  history: vi.fn(),
  create: vi.fn(),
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
  getGraph: vi.fn(() => Promise.resolve({ nodes: [], edges: [] })),
}));

import { ApiError } from "@/lib/apiError";

import { CONFIG, COURSES, DUE, NOTHING_DUE, PLAIN_TILES, SETUP, TILES } from "./fixtures";
import { QuizLauncher } from "./QuizLauncher";

const view = (query = "") => {
  params.value = new URLSearchParams(query);
  return render(<QuizLauncher />);
};

/** The body of the one `POST /sessions`. */
const sent = () => api.create.mock.calls[0][1];

const choose = (key: string) => {
  fireEvent.click(screen.getByTestId("quiz-v2-subject"));
  fireEvent.click(screen.getByTestId(`quiz-v2-subject-option-${key}`));
};

beforeEach(() => {
  term.value = { courses: [COURSES[0]], enrolled: COURSES, ready: true, failed: false };
  api.config.mockResolvedValue(CONFIG);
  api.setup.mockResolvedValue(SETUP);
  api.reviews.mockResolvedValue(NOTHING_DUE);
  api.resume.mockResolvedValue({ session: null });
  api.history.mockResolvedValue({ sessions: [] });
  api.create.mockResolvedValue({ session_id: "qs_1", wanted: 12 });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// ── start a quiz ────────────────────────────────────────────────────────────

it("opens on the student's first course, with the whole course chosen", async () => {
  view();
  expect(await screen.findByTestId("quiz-v2-start-card")).toBeInTheDocument();
  expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c1" });
  expect(screen.getByTestId("quiz-v2-subject")).toHaveTextContent("Whole course");
  expect(screen.getByTestId("quiz-v2-length-standard")).toHaveAttribute("aria-checked", "true");
  expect(screen.getByTestId("quiz-v2-length-quick")).toHaveTextContent("5");
  // The whole course on a Standard 12 is the twelve neediest, here all four.
  expect(screen.getByTestId("quiz-v2-start-summary")).toHaveTextContent("4 concepts · about");
  expect(api.create).not.toHaveBeenCalled();
});

it("says what the quiz is on, and how many concepts that is, once", async () => {
  view();
  await screen.findByTestId("quiz-v2-start-card");
  choose("exam:Midterm 1");
  // The chosen tile names it; the summary counts the concepts; the map's
  // caption is only its key.
  expect(screen.getByTestId("quiz-v2-subject-option-exam:Midterm 1")).toHaveAttribute("aria-checked", "true");
  expect(screen.getByTestId("quiz-v2-start-summary")).toHaveTextContent(/^2 concepts/);
  expect(screen.getByTestId("quiz-v2-concept-map-caption")).toHaveTextContent(/^This quiz$/);
  expect(screen.getByTestId("quiz-v2-mastery-card")).toHaveTextContent(/^Your mastery35%/);
});

it("titles every tile above its box, and keeps one gap", async () => {
  api.history.mockResolvedValue({
    sessions: [
      { id: "qs_7", course_id: "c1", completed_at: null, questions: 5, answered: 5, correct: 4, concepts: [] },
    ],
  });
  view();
  await screen.findByTestId("quiz-v2-history-row-qs_7");
  const tiles = ["start-card", "due-card", "mastery-card", "concept-map", "history"].map((id) =>
    screen.getByTestId(`quiz-v2-${id}`),
  );
  for (const tile of tiles) {
    // The title sits above the box, never inside it.
    expect(tile).not.toHaveClass("card");
    const box = tile.querySelector(":scope > .card");
    expect(box).not.toBeNull();
    expect(box!.querySelector("h2")).toBeNull();
    // The map's graph and History's rows run to their boxes' edges; every
    // other box has the inset.
    const edgeToEdge = ["quiz-v2-concept-map", "quiz-v2-history"].includes(tile.dataset.testid!);
    expect(box).toHaveTwStyle({ padding: edgeToEdge ? "0px" : "20px" });
    // All five sit in the one grid, so the gap between any two is the grid's.
    expect(tile.parentElement).toBe(tiles[0].parentElement);
  }
  const titles = within(screen.getByTestId("quiz-v2-home")).getAllByRole("heading", { level: 2 });
  expect(titles.map((h) => h.textContent)).toEqual([
    "Start a quiz",
    "Due for review",
    "Your mastery",
    "Concepts",
    "History",
  ]);
  expect(new Set(titles.map((h) => h.className)).size).toBe(1);
  expect(tiles[0].parentElement).toHaveTwStyle({ gap: "24px" });
});

it("keeps the buttons that sit side by side at one height, the primary last", async () => {
  view();
  const start = await screen.findByTestId("quiz-v2-start");
  const more = screen.getByTestId("quiz-v2-advanced-open");
  expect(start).toHaveTwStyle({ height: "40px" });
  expect(more).toHaveTwStyle({ height: "40px" });
  expect(more.compareDocumentPosition(start) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("starts a whole-course quiz on the concepts that need the most work", async () => {
  // `concepts: []` would get the first three concepts of the graph, so the
  // home names them itself: neediest first.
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
  // Its own page, which comes back to the quiz home.
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith(
      "/quiz/session/qs_1?from=builder&return=%2Fquiz%3Fcourse%3Dc1&course=c1",
    ),
  );
});

it("sends no more concepts than the quiz has questions", async () => {
  const many = Array.from({ length: 8 }, (_, i) => ({
    ...TILES[0],
    concept_id: `m${i}`,
    name: `Concept ${i}`,
    need: i,
  }));
  api.setup.mockResolvedValue({ ...SETUP, concepts: many });
  view();
  fireEvent.click(await screen.findByTestId("quiz-v2-length-quick"));
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent().length).toBe("quick");
  expect(sent().concepts).toEqual(["m7", "m6", "m5", "m4", "m3"]);
});

it("starts a quiz for one exam on that exam's concepts", async () => {
  view();
  await screen.findByTestId("quiz-v2-start-card");
  choose("exam:Midterm 1");
  expect(screen.getByTestId("quiz-v2-subject")).toHaveTextContent("Midterm 1");
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent()).toMatchObject({ concepts: ["n1", "n2"], preset: "ai_next_exam", length: "standard" });
});

it("offers one choice per exam, after the whole course", async () => {
  view();
  const options = within(await screen.findByTestId("quiz-v2-subject"))
    .getAllByRole("radio")
    .map((o) => o.getAttribute("data-testid"));
  expect(options).toEqual([
    "quiz-v2-subject-option-course",
    "quiz-v2-subject-option-exam:Midterm 1",
    "quiz-v2-subject-option-exam:Final",
  ]);
});

it("starts a course with no exam on the generic exam mix", async () => {
  // "Best for next exam" needs an exam to be best for.
  api.setup.mockResolvedValue({ ...SETUP, concepts: PLAIN_TILES });
  view();
  fireEvent.click(await screen.findByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent()).toMatchObject({ preset: "exam_style", types: ["mc"] });
});

it("says why it cannot start a course with no concepts", async () => {
  api.setup.mockResolvedValue({ ...SETUP, concepts: [] });
  view();
  expect(await screen.findByTestId("quiz-v2-start")).toBeDisabled();
  expect(screen.getByTestId("quiz-v2-start-why")).toHaveTextContent("no concepts yet");
});

// ── review what's due ───────────────────────────────────────────────────────

it("says what is due and starts a quick review of it", async () => {
  api.reviews.mockResolvedValue(DUE);
  view();
  expect(await screen.findByTestId("quiz-v2-due-meta")).toHaveTextContent("4 questions");
  expect(screen.getByTestId("quiz-v2-due-backlog")).toHaveTextContent("2 of 6 concepts due");
  // Each number once: the questions, the concepts of the backlog, the time.
  expect(screen.getByTestId("quiz-v2-due-card")).toHaveTextContent(
    /^Due for review4 questions2 of 6 concepts due · about 3 minStart review$/,
  );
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

it("says so once when nothing is due", async () => {
  view();
  await screen.findByTestId("quiz-v2-due-none");
  expect(screen.getByTestId("quiz-v2-due-card")).toHaveTextContent(/^Due for reviewAll caught upConcepts you practise come back here/);
  expect(screen.queryByTestId("quiz-v2-due-start")).toBeNull();
});

it("counts the due concepts plainly when the review clears them all", async () => {
  api.reviews.mockResolvedValue({ ...DUE, due_total: 2 });
  view();
  await screen.findByTestId("quiz-v2-due-meta");
  expect(screen.getByTestId("quiz-v2-due-card")).toHaveTextContent(
    /^Due for review4 questions2 concepts · about 3 minStart review$/,
  );
  expect(screen.queryByTestId("quiz-v2-due-backlog")).toBeNull();
});

it("holds the due card's shape while the schedule is read", async () => {
  api.reviews.mockReturnValue(new Promise(() => {}));
  view();
  const loading = await screen.findByTestId("quiz-v2-due-loading");
  expect(loading).toHaveAttribute("role", "status");
  expect(screen.getByTestId("quiz-v2-due-card")).toHaveAttribute("aria-busy", "true");
  expect(loading.querySelectorAll(".skeleton").length).toBeGreaterThan(0);
});

it("keeps the page working when the due read fails", async () => {
  api.reviews.mockRejectedValue(new Error("down"));
  view();
  expect(await screen.findByTestId("quiz-v2-due-none")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-start")).toBeEnabled();
  expect(screen.queryByTestId("quiz-v2-error")).toBeNull();
});

// ── the concept map and the mastery card ────────────────────────────────────

const litIds = () =>
  (screen.getByTestId("quiz-v2-concept-graph").getAttribute("data-lit") ?? "").split(" ").filter(Boolean).sort();

it("lights the concepts the Start card would quiz, and the mastery card follows", async () => {
  view();
  await screen.findByTestId("quiz-v2-start-card");
  choose("exam:Midterm 1");
  // Midterm 1 is Recursion (20%) and Loops (50%).
  expect(litIds()).toEqual(["n1", "n2"]);
  expect(screen.getByTestId("quiz-v2-concept-map-caption")).toHaveTextContent("This quiz");
  expect(screen.getByTestId("quiz-v2-mastery-percent")).toHaveTextContent("35%");
});

it("lights a past quiz's concepts while the student points at its row, then lets go", async () => {
  api.history.mockResolvedValue({
    sessions: [
      {
        id: "qs_7",
        course_id: "c1",
        completed_at: "2026-11-24T15:00:00Z",
        questions: 12,
        answered: 12,
        correct: 9,
        concepts: [{ concept_id: "n3", name: "Graphs" }],
      },
    ],
  });
  view();
  const row = await screen.findByTestId("quiz-v2-history-row-qs_7");
  fireEvent.mouseEnter(row);
  expect(litIds()).toEqual(["n3"]);
  // The map's caption says whose concepts are lit; the mastery card follows.
  expect(screen.getByTestId("quiz-v2-concept-map-caption")).toHaveTextContent(/^Nov 24 quiz$/);
  expect(screen.getByTestId("quiz-v2-mastery-percent")).toHaveTextContent("80%");
  fireEvent.mouseLeave(row);
  expect(litIds()).toEqual(["n1", "n2", "n3", "n4"]);
  expect(screen.getByTestId("quiz-v2-concept-map-caption")).toHaveTextContent(/^This quiz$/);
  // Keyboard focus points at a row the same way.
  fireEvent.focus(row);
  expect(litIds()).toEqual(["n3"]);
});

// ── history ─────────────────────────────────────────────────────────────────

it("lists the unfinished quiz first, then the finished ones", async () => {
  api.resume.mockResolvedValue({
    session: { id: "qs_9" },
    progress: { answered: 3, total: 12 },
    concepts: [
      { concept_id: "n1", name: "Recursion" },
      { concept_id: "n2", name: "Loops" },
      { concept_id: "n3", name: "Graphs" },
    ],
  });
  api.history.mockResolvedValue({
    sessions: [
      {
        id: "qs_7",
        course_id: "c1",
        completed_at: "2026-11-24T15:00:00Z",
        questions: 12,
        answered: 12,
        correct: 9,
        concepts: [
          { concept_id: "n1", name: "Recursion" },
          { concept_id: "n2", name: "Loops" },
        ],
      },
      { id: "qs_6", course_id: "c1", completed_at: null, questions: null, answered: null, correct: null, concepts: [] },
    ],
  });
  view();
  const resume = await screen.findByTestId("quiz-v2-history-resume");
  // Titled as a finished quiz is, and "in progress" said once: the chip,
  // beside how far in it is.
  expect(resume).toHaveTextContent(/^Recursion · Loops \+1 more3 of 12 answeredIn progress$/);
  expect(within(resume).getByText("In progress")).toHaveClass("chip");
  expect(resume).toHaveAttribute("href", "/quiz/session/qs_9?from=builder&return=%2Fquiz%3Fcourse%3Dc1");

  const finished = screen.getByTestId("quiz-v2-history-row-qs_7");
  expect(finished).toHaveTextContent(/^Recursion · LoopsNov 24 · 12 questions75%$/);
  expect(finished).toHaveAttribute("href", "/quiz/session/qs_7?from=builder&return=%2Fquiz%3Fcourse%3Dc1");
  expect(screen.getByTestId("quiz-v2-history-score-qs_7")).toHaveTextContent("75%");
  // A session that kept no score shows none, rather than 0%.
  expect(screen.getByTestId("quiz-v2-history-row-qs_6")).toHaveTextContent("Your quiz");
  expect(screen.queryByTestId("quiz-v2-history-score-qs_6")).toBeNull();

  const rows = within(screen.getByTestId("quiz-v2-history")).getAllByRole("link");
  expect(rows[0]).toBe(resume);
  expect(api.history).toHaveBeenCalledWith("u1", { courseId: "c1", limit: 20 });
});

it("says so when there are no quizzes yet", async () => {
  view();
  expect(await screen.findByTestId("quiz-v2-history-empty")).toBeInTheDocument();
});

it("keeps the page working when the history read fails", async () => {
  api.history.mockRejectedValue(new Error("down"));
  api.resume.mockRejectedValue(new Error("down"));
  view();
  expect(await screen.findByTestId("quiz-v2-history-empty")).toBeInTheDocument();
  expect(screen.getByTestId("quiz-v2-start")).toBeEnabled();
});

// ── what a link can say ─────────────────────────────────────────────────────

it("opens on the concept a link named, and starts on it", async () => {
  // A concept link carries no course: the concepts say which one.
  view("concept=n1&from=tree");
  expect(await screen.findByTestId("quiz-v2-subject")).toHaveTextContent("Recursion");
  expect(api.setup).toHaveBeenCalledWith("u1", { courseId: null });
  expect(api.create).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent()).toMatchObject({ concepts: ["n1"], course_id: null, entry: "tree" });
});

it("names several linked concepts, in the link's order", async () => {
  view("concepts=n2,n1");
  expect(await screen.findByTestId("quiz-v2-subject")).toHaveTextContent("Loops · Recursion");
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent().concepts).toEqual(["n2", "n1"]);
});

it("opens the quiz on arrival for ?start=1, and goes to its page", async () => {
  view("concept=n1&start=1&from=link&return=%2Fstudy");
  await waitFor(() =>
    expect(replace).toHaveBeenCalledWith("/quiz/session/qs_1?from=link&return=%2Fstudy"),
  );
  // `?from=link&return=/study` is the hub. `quiz_v2_sessions.entry` is a
  // CHECK over eight values, and "link" is not one of them.
  expect(sent()).toMatchObject({ concepts: ["n1"], entry: "hub_up_next" });
  // Nothing of the home is drawn on the way.
  expect(screen.queryByTestId("quiz-v2-start-card")).toBeNull();
});

it("opens one quiz for one link, however often it re-renders", async () => {
  // A generation is one of the twenty sessions a student's day allows
  // (§6.7), so a second one is not a wasted request: it is a spent slot.
  const { rerender } = view("concept=n1&start=1");
  rerender(<QuizLauncher />);
  rerender(<QuizLauncher />);
  await waitFor(() => expect(api.create).toHaveBeenCalledTimes(1));
  rerender(<QuizLauncher />);
  expect(api.create).toHaveBeenCalledTimes(1);
});

it("shows the home when ?start=1 has nothing to start", async () => {
  api.setup.mockResolvedValue({ ...SETUP, concepts: [] });
  view("start=1");
  expect(await screen.findByTestId("quiz-v2-start-card")).toBeInTheDocument();
  expect(api.create).not.toHaveBeenCalled();
});

it("opens on the course a link named", async () => {
  view("course=c2");
  await screen.findByTestId("quiz-v2-start-card");
  expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c2" });
  expect(api.history).toHaveBeenCalledWith("u1", { courseId: "c2", limit: 20 });
  // The term has one course; the link's is listed beside it.
  expect(screen.getByTestId("course-picker")).toHaveValue("c2");
});

it("waits for the course list before reading anything", async () => {
  term.value = { courses: [], enrolled: [], ready: false, failed: false };
  const { rerender } = view();
  // The bento in outline, not a line of text.
  const loading = screen.getByTestId("quiz-v2-home-loading");
  expect(loading).toHaveAttribute("aria-busy", "true");
  expect(loading.querySelectorAll(".card")).toHaveLength(5);
  expect(api.setup).not.toHaveBeenCalled();
  term.value = { courses: [COURSES[0]], enrolled: COURSES, ready: true, failed: false };
  rerender(<QuizLauncher />);
  await screen.findByTestId("quiz-v2-start-card");
  expect(api.setup).toHaveBeenCalledTimes(1);
  expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c1" });
});

it("changes course from the picker, when there is more than one", async () => {
  term.value = { courses: COURSES, enrolled: COURSES, ready: true, failed: false };
  view();
  await screen.findByTestId("quiz-v2-start-card");
  fireEvent.change(screen.getByTestId("course-picker"), { target: { value: "c2" } });
  await waitFor(() => expect(api.setup).toHaveBeenCalledWith("u1", { courseId: "c2" }));
  fireEvent.click(await screen.findByTestId("quiz-v2-start"));
  await waitFor(() => expect(api.create).toHaveBeenCalled());
  expect(sent().course_id).toBe("c2");
});

it("shows no course picker for a student with one course", async () => {
  view();
  await screen.findByTestId("quiz-v2-start-card");
  expect(screen.queryByTestId("course-picker")).toBeNull();
});

it("keeps the way back a link named, here and on the quiz", async () => {
  view("from=hub");
  await screen.findByTestId("quiz-v2-start-card");
  expect(screen.getByTestId("back-link")).toHaveAttribute("href", "/study");
  expect(screen.getByTestId("back-link")).toHaveTextContent("Study Hub");
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  await waitFor(() => expect(replace).toHaveBeenCalledWith("/quiz/session/qs_1?from=hub&course=c1"));
});

it("says Back for a return path it has no name for", async () => {
  view("from=link&return=%2Fnotetaker");
  await screen.findByTestId("quiz-v2-start-card");
  expect(screen.getByTestId("back-link")).toHaveAttribute("href", "/notetaker");
  expect(screen.getByTestId("back-link")).toHaveTextContent(/^Back$/);
});

it("goes back to Study, as the other Study tools do, when nothing else says where", async () => {
  view();
  await screen.findByTestId("quiz-v2-start-card");
  expect(screen.getByTestId("back-link")).toHaveAttribute("href", "/study?course=c1");
  expect(screen.getByTestId("back-link")).toHaveTextContent("Study");
});

it("lands on the due card for ?reviews=1, and starts nothing", async () => {
  api.reviews.mockResolvedValue(DUE);
  view("reviews=1&from=hub");
  const card = await screen.findByTestId("quiz-v2-due-card");
  await waitFor(() => expect(card).toHaveFocus());
  expect(screen.getByTestId("quiz-v2-start-card")).toBeInTheDocument();
  expect(api.create).not.toHaveBeenCalled();
});

// ── failures ────────────────────────────────────────────────────────────────

it("offers the same quiz again when the request never arrived", async () => {
  // A thrown fetch is the network, not the pipeline, and the rate-limit
  // slot was never spent, so offering a retry is honest.
  api.create.mockRejectedValueOnce(new Error("offline"));
  view();
  await screen.findByTestId("quiz-v2-start-card");
  choose("exam:Final");
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  expect(await screen.findByTestId("quiz-v2-error")).toBeInTheDocument();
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
  await screen.findByTestId("quiz-v2-start-card");
  choose("exam:Final");
  fireEvent.click(screen.getByTestId("quiz-v2-start"));
  const alert = await screen.findByTestId("quiz-v2-error");
  expect(alert).toHaveAttribute("data-code", "QUIZ_V2_RATE_LIMITED");
  expect(screen.queryByTestId("quiz-v2-error-retry")).toBeNull();
  // The way out is back to the home, as the student left it.
  fireEvent.click(screen.getByTestId("quiz-v2-error-setup"));
  expect(screen.queryByTestId("quiz-v2-error")).toBeNull();
  expect(screen.getByTestId("quiz-v2-subject")).toHaveTextContent("Final");
  expect(screen.getByTestId("quiz-v2-start")).toBeEnabled();
});

it("shows the failure, not a blank page, when ?start=1 cannot open a quiz", async () => {
  api.create.mockRejectedValue(new Error("offline"));
  view("concept=n1&start=1");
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
