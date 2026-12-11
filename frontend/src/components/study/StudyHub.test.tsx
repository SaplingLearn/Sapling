// @vitest-environment jsdom
/**
 * Study hub (Sapling Study v2): every panel renders from the real clients, and
 * each control does what the design says (tabs, tool buttons -> tool pages, manage
 * dates -> calendar writes, legend filter, tile menu).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { clearReadCache } from "@/lib/readCache";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/study",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "u1", userReady: true }) }));

vi.mock("@/lib/api", () => ({
  getGraph: vi.fn(),
  getAllAssignments: vi.fn(),
  saveAssignments: vi.fn(async () => ({ saved_count: 1 })),
  updateAssignment: vi.fn(async () => ({ updated: true })),
  deleteAssignment: vi.fn(async () => ({ deleted: true })),
  getFlashcards: vi.fn(),
}));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: vi.fn() }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: vi.fn() }));
vi.mock("@/lib/quizV2/api", () => ({ fetchQuizV2History: vi.fn() }));
vi.mock("@/lib/studyApi", () => ({
  getStudyDaily: vi.fn(),
  setStudyDailyGoal: vi.fn(async (_u: string, m: number) => ({ goal_minutes: m })),
  getStudyNext: vi.fn(),
}));
vi.mock("@/lib/topicChecklistApi", () => ({ getTopicChecklist: vi.fn(), refreshTopicChecklist: vi.fn() }));
const flagState = vi.hoisted(() => ({ hideQuiz: false, flags: {} as Record<string, string> }));
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({
    flags: flagState.hideQuiz ? { ...flagState.flags, hide_quiz: "on" } : flagState.flags,
    ready: true,
  }),
  useFlag: (key: string) => flagState.flags[key] ?? "off",
}));

import { StudyHub } from "./StudyHub";
import { HUB_IN, HUB_IN_LATE, HUB_OUT, HUB_SWITCH_MS, HUB_WHOLE } from "./hubMotion";
import { ToastProvider } from "../ToastProvider";
import * as api from "@/lib/api";
import { listAttempts } from "@/lib/quiz/api";
import { fetchQuizV2History } from "@/lib/quizV2/api";
import type { QuizV2HistoryRow } from "@/lib/quizV2/types";
import { getStudyDaily, getStudyNext, setStudyDailyGoal } from "@/lib/studyApi";
import { listGuides } from "@/lib/studyGuide/api";
import type { GuideCard } from "@/lib/studyGuide/types";
import { getTopicChecklist, refreshTopicChecklist } from "@/lib/topicChecklistApi";
import type { EnrolledCourse } from "@/lib/api";
import { twStyle } from "@/test-utils/twStyle";

const TODAY = new Date(2026, 10, 8, 12);
const iso = (d: number) => `2026-11-${String(d).padStart(2, "0")}`;
const COURSE = { course_id: "c1", course_code: "CS101", course_name: "Intro to CS", color: "#2868B0" } as EnrolledCourse;
const COURSE2 = { course_id: "c2", course_code: "MA225", course_name: "Calculus", color: "#B04A28" } as EnrolledCourse;
const node = (id: string, name: string, tier: string, score: number) => ({ id, course_id: "c1", concept_name: name, mastery_tier: tier, mastery_score: score });
/** A checklist topic: `on` lists the assessment ids the outline puts it on. */
const topic = (id: string, name: string, parent_id: string | null, node_id: string | null, on: string[] = []) =>
  ({ id, name, parent_id, node_id, assessments: on.map(a => ({ id: a })) });
/** A checklist read as the server serves it: each exam's concepts
 *  (`assessment_concepts`, backend/services/assessment_links.py) are, here,
 *  the nodes of the fixture topics that list that exam. */
type FixtureTopic = { node_id: string | null; assessments?: { id: string }[]; assessment_ids?: string[] };
const withLinks = <T extends { topics: unknown }>(read: T) => {
  const links: Record<string, string[]> = {};
  for (const t of read.topics as FixtureTopic[]) {
    for (const exam of t.assessment_ids ?? (t.assessments ?? []).map(a => a.id)) {
      if (t.node_id) (links[exam] ??= []).push(t.node_id);
    }
  }
  return { ...read, assessment_concepts: links };
};
/** An outline that puts the four concepts under two real categories. */
const CATEGORISED = [
  topic("fundamentals", "Programming Fundamentals", null, null),
  topic("control-flow", "Control Flow", null, null),
  topic("t-var", "Variables", "fundamentals", "var"),
  topic("t-arr", "Arrays", "fundamentals", "arr"),
  topic("t-loop", "Loops", "control-flow", "loop"),
  topic("t-rec", "Recursion", "control-flow", "rec"),
];
/** The band's label on the default tab, All concepts: the whole course. */
const COURSE_READINESS = "CS101 Mastery";
/** The band's label once Exam 2's tab is picked. The band is named for the
 *  SELECTED exam whether or not the outline links concepts to it; with nothing
 *  linked (the default below) `readiness-unlinked-note` is what says the
 *  figure under it is the whole course's. */
const EXAM_READINESS = "Ready for Exam 2";
/** The hub is in with its exams: their tabs are up, All concepts selected. */
const hubLoaded = async () => {
  await screen.findByRole("tab", { name: /Exam 2/ });
  return screen.findByText(COURSE_READINESS);
};
/** What a student does to study for Exam 2: pick its tab (All concepts is the default). */
const pickExam2 = async () => {
  fireEvent.click(await screen.findByRole("tab", { name: /Exam 2/ }));
  return screen.findByText(EXAM_READINESS);
};
/** The caveat shown when the figure is wider than the exam named above it. */
const unlinkedNote = () => screen.queryByTestId("readiness-unlinked-note");

beforeEach(() => {
  vi.clearAllMocks(); // call history only; each test's implementations are set below
  push.mockReset();
  flagState.hideQuiz = false;
  flagState.flags = {};
  // No outline by default, and none to generate: the roadmap keeps its
  // prerequisite-layer fallback, which is what these assertions were written
  // against, and no exam has concepts of its own.
  vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: [], needs_refresh: false }) as never);
  vi.mocked(refreshTopicChecklist).mockResolvedValue(withLinks({ topics: [], needs_refresh: false }) as never);
  // No learner-next unless a case gives one: the graph-tier Focus / Quick Reviews.
  vi.mocked(getStudyNext).mockRejectedValue(new Error("no learner-next"));
  vi.mocked(api.getGraph).mockResolvedValue({
    nodes: [
      node("var", "Variables", "mastered", 0.96),
      node("loop", "Loops", "learning", 0.6),
      node("rec", "Recursion", "struggling", 0.3),
      node("arr", "Arrays", "unexplored", 0),
    ],
    edges: [
      { source: "var", target: "loop", relationship_type: "prerequisite" },
      { source: "loop", target: "rec", relationship_type: "prerequisite" },
    ],
    stats: {},
  });
  vi.mocked(api.getAllAssignments).mockResolvedValue({
    assignments: [
      { id: "hw", user_id: "u1", title: "Lab 5", due_date: iso(10), assignment_type: "homework", course_id: "c1" },
      { id: "e2", user_id: "u1", title: "Exam 2", due_date: iso(18), assignment_type: "exam", course_id: "c1" },
      { id: "q1", user_id: "u1", title: "Quiz 3", due_date: iso(20), assignment_type: "quiz", course_id: "c1" },
      { id: "other", user_id: "u1", title: "Other Final", due_date: iso(20), assignment_type: "exam", course_id: "c2" },
    ],
  });
  vi.mocked(api.getFlashcards).mockResolvedValue({ flashcards: [{ id: "f1", topic: "Loops", last_reviewed_at: new Date(2026, 10, 8, 9).toISOString() }] });
  vi.mocked(listGuides).mockResolvedValue({ guides: [] });
  vi.mocked(listAttempts).mockResolvedValue({
    total: 1, limit: 100, offset: 0,
    attempts: [{
      quiz_id: "a1", status: "completed", concept_node_id: "rec", concept_name: "Recursion", course_id: "c1",
      score: 6, total: 10, difficulty: "medium", mastery_before: 0.25, mastery_after: 0.3, p_delta: 0.05,
      created_at: new Date(2026, 10, 7, 10).toISOString(), completed_at: new Date(2026, 10, 7, 10, 10).toISOString(),
    }],
  });
  vi.mocked(fetchQuizV2History).mockResolvedValue({ sessions: [] });
  vi.mocked(getStudyDaily).mockResolvedValue({
    goal_minutes: 40, today: iso(8),
    days: [2, 3, 4, 5, 6, 7, 8].map(d => ({ date: iso(d), minutes: d === 8 ? 25 : 10, quiz: d === 8 ? 10 : 0, flashcards: 5, tutor: d === 8 ? 10 : 5, quizzes: 1, cards: 10, sessions: 1 })),
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

const renderHub = (props: Partial<React.ComponentProps<typeof StudyHub>> = {}) => render(
  <ToastProvider>
    <StudyHub courses={[COURSE]} coursesReady semester="" semesterReady isMobile={false} today={TODAY} {...props} />
  </ToastProvider>,
);

describe("StudyHub", () => {
  it("renders readiness, exam tabs, deadline pill and bell from real data", async () => {
    renderHub();
    // mean of 96, 60, 30, 0
    await waitFor(() => expect(screen.getByTestId("readiness-pct").textContent).toBe("47%"));
    // The default tab is All concepts: the course's own mastery, no caveat.
    expect(screen.getByText(COURSE_READINESS)).toBeTruthy();
    expect(unlinkedNote()).toBeNull();
    const tabs = screen.getAllByRole("tab").map(t => t.textContent);
    expect(tabs).toEqual(["All concepts4 concepts", "Exam 2Wed, Nov 18", "Quiz 3Fri, Nov 20"]); // homework never a tab
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("All concepts4 concepts");
    // Nothing links concepts to Exam 2, so on its tab the 47% is still the
    // course's — but the band is named for the exam, and the note says why.
    await pickExam2();
    expect(screen.getByTestId("readiness-pct").textContent).toBe("47%");
    expect(unlinkedNote()!.textContent).toBe("No topics are linked to Exam 2 yet.");
    // Due-soon work is not called out on the page; the bell counts and lists it.
    expect(screen.queryByText(/Lab 5/)).toBeNull();
    expect(screen.getByLabelText("Upcoming deadlines, 1 this week")).toBeTruthy();
    // Up Next is the struggling concept, with its prerequisite and last quiz.
    const card = screen.getByTestId("focus-card");
    expect(within(card).getByText("Up Next")).toBeTruthy();
    expect(within(card).getByText("Recursion")).toBeTruthy();
    expect(within(card).getByText("Loops")).toBeTruthy();
    // The block names the concept and how to start on it; no quiz history.
    expect(within(card).getByRole("link", { name: "Start quiz" })).toBeTruthy();
    expect(within(card).getByTestId("focus-learn").getAttribute("href")).toContain("concept=rec");
    expect(within(card).getByTestId("focus-learn").textContent).toMatch(/Learn/);
    expect(within(card).queryByText(/Last Quiz/i)).toBeNull();
    // Legend counts.
    expect(screen.getByRole("button", { name: /1\s*Struggling/ })).toBeTruthy();
    // Daily goal and recent activity.
    const goalCard = screen.getByTestId("daily-goal");
    expect(within(goalCard).getByRole("button", { name: /Daily goal: 40 minutes/ })).toBeTruthy();
    expect(within(goalCard).queryByLabelText("Edit daily goal")).toBeNull(); // the gear is gone
    expect(screen.getAllByText("Recursion Quiz")).toHaveLength(1); // recent activity only
    expect(screen.getByRole("button", { name: "Mastery change: Recursion +5%" }).textContent).toBe("+5%"); // beside the score
    expect(screen.getByText("1 card")).toBeTruthy();
  });

  it("keeps the reviews for a student with no course this term", async () => {
    renderHub({ courses: [], railReviews: <div data-testid="reviews-slot">due</div> });
    expect(await screen.findByTestId("reviews-slot")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Study" })).toBeTruthy();
  });

  it("offers Quiz in the Study tools unless hide_quiz hides it (#620)", async () => {
    renderHub();
    await waitFor(() => expect(screen.getByTestId("readiness-pct").textContent).toBe("47%"));
    const tools = screen.getByRole("navigation", { name: "Study tools" });
    expect(within(tools).getByRole("button", { name: "Quiz" })).toBeTruthy();
    // The Study tour points at it (components/tour/tours.ts).
    expect(screen.getByTestId("study-tools")).toBe(tools);
    expect(screen.queryByTestId("study-empty")).toBeNull();
    cleanup();

    flagState.hideQuiz = true;
    try {
      renderHub();
      await waitFor(() => expect(screen.getByTestId("readiness-pct").textContent).toBe("47%"));
      const hidden = screen.getByRole("navigation", { name: "Study tools" });
      expect(within(hidden).queryByRole("button", { name: "Quiz" })).toBeNull();
      expect(within(hidden).getByRole("button", { name: "Flashcards" })).toBeTruthy();
    } finally {
      flagState.hideQuiz = false;
    }
  });

  it("names the roadmap columns from the course's checklist, not the fallback labels", async () => {
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: CATEGORISED }) as never);
    renderHub();
    const roadmap = await screen.findByLabelText("Roadmap");
    await waitFor(() => expect(within(roadmap).getByText("Programming Fundamentals")).toBeTruthy());
    expect(within(roadmap).getByText("Control Flow")).toBeTruthy();
    expect(within(roadmap).queryByText("Foundations")).toBeNull();
    expect(within(roadmap).queryByText("Core Methods")).toBeNull();
  });

  it("a course over the concept cap shows 20 tiles, says so, and shows all on a tap", async () => {
    vi.mocked(api.getGraph).mockResolvedValue({
      nodes: Array.from({ length: 30 }, (_, i) => node(`k${i}`, `Concept ${i}`, "learning", 0.5)), edges: [], stats: {},
    });
    renderHub();
    const roadmap = await screen.findByLabelText("Roadmap");
    const note = await within(roadmap).findByTestId("roadmap-cap");
    expect(note.textContent).toMatch(/Showing 20 of 30 concepts/);
    expect(within(roadmap).getAllByTestId(/^tile-k/)).toHaveLength(20);
    fireEvent.click(within(roadmap).getByTestId("roadmap-cap-toggle"));
    await waitFor(() => expect(within(roadmap).getAllByTestId(/^tile-k/)).toHaveLength(30));
    expect(within(roadmap).getByTestId("roadmap-cap").textContent).toMatch(/Showing all 30 concepts.*Show fewer/);
  });

  it("says nothing about a cap for a course under it", async () => {
    renderHub();
    const roadmap = await screen.findByLabelText("Roadmap");
    await waitFor(() => expect(within(roadmap).getByText("Foundations")).toBeTruthy());
    expect(within(roadmap).queryByTestId("roadmap-cap")).toBeNull();
  });

  it("keeps the fallback labels when the course has no checklist", async () => {
    renderHub(); // beforeEach mocks an empty outline
    const roadmap = await screen.findByLabelText("Roadmap");
    await waitFor(() => expect(within(roadmap).getByText("Foundations")).toBeTruthy());
  });

  it("shows a skeleton while loading, never the add-a-course empty state", async () => {
    // The course list has not come back yet: an empty `courses` here means
    // "not loaded", not "this student has none".
    renderHub({ courses: [], coursesReady: false });
    expect(screen.getByRole("status", { name: "Loading your study hub" })).toBeTruthy();
    expect(screen.queryByText(/Add a course to get a study roadmap/)).toBeNull();
  });

  it("keeps the skeleton up until the concepts land", async () => {
    renderHub();
    expect(screen.getByRole("status", { name: "Loading your study hub" })).toBeTruthy();
    // Once the graph resolves the real hub replaces it.
    await waitFor(() => expect(screen.queryByRole("status", { name: "Loading your study hub" })).toBeNull());
    expect(screen.getByTestId("readiness-pct")).toBeTruthy();
  });

  it("shows the empty state once the load finishes with no courses", async () => {
    renderHub({ courses: [], coursesReady: true });
    expect(await screen.findByText(/Add a course to get a study roadmap/)).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Loading your study hub" })).toBeNull();
    // What the Study tour explains instead of the tools, which this page doesn't have.
    expect(screen.getByTestId("study-empty").textContent).toContain("Add a course to get a study roadmap");
    expect(screen.queryByTestId("study-tools")).toBeNull();
  });

  it("a concept's own menu sends every tool to THAT concept", async () => {
    renderHub();
    await hubLoaded();
    // Open the struggling concept's "..." menu.
    fireEvent.click(screen.getByRole("button", { name: "Actions for Recursion" }));
    const menu = await screen.findByRole("menu");
    const href = (name: RegExp) =>
      within(menu).getByRole("menuitem", { name }).getAttribute("href");
    expect(href(/Quiz Me/)).toContain("concept=rec");
    expect(href(/Flashcards/)).toBe("/flashcards?course=c1&concepts=Recursion&start=1");
    // No Study Guide here: a guide is not per concept (header only).
    expect(within(menu).queryByRole("menuitem", { name: /Study Guide/i })).toBeNull();
    expect(within(screen.getByTestId("focus-card")).queryByText(/study guide/i)).toBeNull();
  });

  it("the header's Study Guide opens the Study Guides home, whatever exam is selected", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Study Guide" }));
    expect(push).toHaveBeenLastCalledWith("/study/guide");
    push.mockClear();
    fireEvent.click(screen.getByRole("tab", { name: /Quiz 3/ }));
    fireEvent.click(screen.getByRole("button", { name: "Study Guide" }));
    expect(push).toHaveBeenLastCalledWith("/study/guide");
  });

  it("Recent Activity links each of the course's guides to its reader", async () => {
    const guide = (id: string, over: Partial<GuideCard> = {}): GuideCard => ({
      id, title: "Recursion for Exam 2", course_id: "c1", course_name: "Intro to CS", course_code: "CS101", semester: null,
      scope_kind: "exam", scope_label: "Exam 2", goal: "exam_prep", depth: "standard", status: "ready",
      generated_at: new Date(2026, 10, 6, 9).toISOString(), created_at: new Date(2026, 10, 6, 8).toISOString(),
      saved_at: null, new_materials: 0, bars: [], counts: { sections: 0, blocks: 0, practice: 0, minutes: 0 }, ...over,
    });
    vi.mocked(listGuides).mockResolvedValue({ guides: [guide("g1"), guide("g2", { course_id: "c2", title: "Limits" })] });
    renderHub();
    await hubLoaded();
    const row = await screen.findByTestId("recent-gg1");
    expect(listGuides).toHaveBeenCalledWith("u1");
    expect(row.getAttribute("href")).toBe("/study/guide/g1");
    expect(within(row).getByText("Recursion for Exam 2")).toBeTruthy();
    expect(within(row).getByText("Study Guide · Nov 6")).toBeTruthy();
    // Another course's guide is not this course's activity.
    expect(screen.queryByTestId("recent-gg2")).toBeNull();
  });

  /** A finished quiz v2 session on Recursion, later than the fixture's attempt. */
  const quizSession = (id: string, over: Partial<QuizV2HistoryRow> = {}): QuizV2HistoryRow => ({
    id, course_id: "c1", completed_at: new Date(2026, 10, 8, 10).toISOString(), questions: 5, answered: 4, correct: 3,
    concepts: [{ concept_id: "rec", name: "Recursion", before: 0, after: 0, answered: 4, correct: 3 }],
    ...over,
  });
  const recentTitles = () => within(screen.getByRole("region", { name: "Recent activity" }))
    .queryAllByText(/^Recursion( Quiz)?$/).map(e => e.textContent);

  it("Recent Activity lists a quiz taken on the Quiz page beside the Tutor's, newest first, linked to its summary", async () => {
    vi.mocked(fetchQuizV2History).mockResolvedValue({ sessions: [
      quizSession("qs_1"),
      quizSession("qs_other", { course_id: "c2", concepts: [] }),
    ] });
    renderHub();
    await hubLoaded();
    const row = await screen.findByTestId("recent-vqs_1");
    expect(fetchQuizV2History).toHaveBeenCalledWith("u1", { limit: 50 });
    expect(row.getAttribute("href")).toBe("/quiz/session/qs_1");
    expect(within(row).getByText("Quiz · Today")).toBeTruthy();
    expect(within(row).getByText("75%")).toBeTruthy();
    // Mastery did not move (nothing measures it): no change is shown, not "+0%".
    expect(within(row).queryByRole("button")).toBeNull();
    // The session (today) is above the older quiz's attempt (yesterday).
    expect(recentTitles()).toEqual(["Recursion", "Recursion Quiz"]);
    // Another course's session is not this course's activity.
    expect(screen.queryByTestId("recent-vqs_other")).toBeNull();
  });

  it("a quiz history that cannot be read leaves the other quiz's rows", async () => {
    vi.mocked(fetchQuizV2History).mockRejectedValue(new Error("history down"));
    renderHub();
    await hubLoaded();
    await waitFor(() => expect(recentTitles()).toEqual(["Recursion Quiz"]));
    cleanup();
    // A later visit: the first one's cached attempts would stand in for the
    // failed read this half is about.
    clearReadCache();

    vi.mocked(fetchQuizV2History).mockResolvedValue({ sessions: [quizSession("qs_1")] });
    vi.mocked(listAttempts).mockRejectedValue(new Error("attempts down"));
    renderHub();
    await hubLoaded();
    await waitFor(() => expect(recentTitles()).toEqual(["Recursion"]));
  });

  it("bell lists every deadline with a colored countdown", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(screen.getByLabelText("Upcoming deadlines, 1 this week"));
    const panel = screen.getByRole("dialog", { name: "Upcoming deadlines" });
    expect(twStyle(within(panel).getByText("in 2 days")).cssText).toContain("var(--err)");
    expect(within(panel).getByText("in 10 days")).toBeTruthy();
    // A dated exam or quiz in the list selects its tab.
    const selected = () => screen.getAllByRole("tab").filter(t => t.getAttribute("aria-selected") === "true").map(t => t.textContent);
    expect(selected()).toEqual(["All concepts4 concepts"]);
    fireEvent.click(within(panel).getByText("Quiz 3"));
    expect(selected()).toEqual(["Quiz 3Fri, Nov 20"]);
  });

  it("the header's Quiz opens the quiz page on this course without starting one", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Quiz" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    // No start=1: the quiz home offers this course; the student starts it.
    expect(push).toHaveBeenLastCalledWith("/quiz?course=c1&from=link&return=%2Fstudy%3Fcourse%3Dc1");
  });

  it("the header's Flashcards opens its page on this course", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Flashcards" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(push).toHaveBeenLastCalledWith("/flashcards?course=c1");
  });

  it("legend chips filter the roadmap and a tile's ... opens its action menu", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(screen.getByRole("button", { name: /1\s*Mastered/ }));
    // Dimmed, the tile recedes but its words stay AA: nothing on it fades but its ring.
    expect(screen.getByTestId("tile-var").dataset.dim).toBeUndefined();
    expect(screen.getByTestId("tile-rec").dataset.dim).toBe("true");
    expect(twStyle(screen.getByTestId("tile-rec")).opacity).toBe("");
    expect(twStyle(within(screen.getByTestId("tile-rec")).getByText("Recursion")).color).toBe("var(--text-muted)");
    // The tile itself only selects; the menu is behind its "..." button.
    fireEvent.click(screen.getByTestId("tile-loop"));
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.click(screen.getByTestId("tile-actions-loop"));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByText("1 Flashcards")).toBeTruthy();
    // The menu items are real links now (middle-click / open-in-new-tab),
    // so the destination is the href rather than a router.push argument.
    // Both ask the tool to START, not just to open.
    expect(within(menu).getByRole("menuitem", { name: /Quiz Me/ }).getAttribute("href"))
      .toBe("/quiz?concept=loop&from=link&return=%2Fstudy%3Fcourse%3Dc1&start=1");
    expect(within(menu).getByRole("menuitem", { name: /1 Flashcards/ }).getAttribute("href"))
      .toBe("/flashcards?course=c1&concepts=Loops&start=1");
  });

  it("a tile holds its two controls side by side, never one inside the other (spec §13 A135)", async () => {
    renderHub();
    await hubLoaded();
    const tile = screen.getByTestId("tile-loop");
    // The tile is no control itself; its select button and its "..." are.
    expect(tile.getAttribute("role")).toBeNull();
    expect(tile.tabIndex).toBe(-1);
    const select = screen.getByTestId("study-tile-select-loop");
    expect(tile.contains(select)).toBe(true);
    expect(select.getAttribute("aria-pressed")).toBe("false");
    expect(select.textContent).toContain("Loops");
    expect(select.querySelector("button, a, [tabindex]")).toBeNull();
    expect(select.contains(screen.getByTestId("tile-actions-loop"))).toBe(false);
    // Its own press selects (Enter and Space are a button's click) ...
    fireEvent.click(select);
    expect(select.getAttribute("aria-pressed")).toBe("true");
    expect(within(screen.getByTestId("focus-card")).getByText("Loops")).toBeTruthy();
    // ... and so does a press anywhere else on the tile, once: the second unselects.
    fireEvent.click(tile);
    expect(select.getAttribute("aria-pressed")).toBe("false");
    // The squares beside the figure are a group of toggles, one per concept.
    const squares = within(screen.getByRole("group", { name: "Concepts" })).getAllByRole("button");
    expect(squares.map(sq => sq.getAttribute("aria-pressed"))).toEqual(squares.map(() => "false"));
  });

  it("only one tile menu is open; Esc and an outside press close it", async () => {
    renderHub();
    await hubLoaded();
    const loop = screen.getByTestId("tile-loop");
    const loopMore = screen.getByTestId("tile-actions-loop");
    fireEvent.click(loopMore);
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    expect(loopMore.getAttribute("aria-expanded")).toBe("true");
    // The open menu's tile (and its column) are lifted over the later tiles,
    // or the next tile paints over the menu.
    expect(loop.className).toContain("lifted");
    expect(screen.getByTestId("tile-rec").className).not.toContain("lifted");

    // Esc closes it and hands focus back to the "..." that opened it.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(loopMore);

    // Opening another tile's menu swaps it over rather than stacking two.
    fireEvent.click(loopMore);
    const rec = screen.getByTestId("tile-rec");
    const recMore = screen.getByTestId("tile-actions-rec");
    fireEvent.pointerDown(recMore);
    fireEvent.click(recMore);
    const menus = screen.getAllByRole("menu");
    expect(menus).toHaveLength(1);
    expect(rec.contains(menus[0])).toBe(true);

    // A press inside the menu keeps it; a press anywhere else closes it.
    fireEvent.pointerDown(menus[0]);
    expect(screen.getAllByRole("menu")).toHaveLength(1);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("hovering a tile never swaps the focus card (no layout jump); the gap shows on the tile", async () => {
    renderHub();
    await hubLoaded();
    const card = screen.getByTestId("focus-card");
    expect(within(card).getByText("Recursion")).toBeTruthy();
    // The prerequisite gap is no longer a banner beside the figure: it is the
    // mark on the concept's own tile (the reason as its tooltip), and a mark
    // on the block's prerequisite line that OPENS the reason. Neither is in
    // flow, so neither moves the roadmap when the selection changes.
    expect(screen.queryByTestId("focus-gap-warning")).toBeNull();
    expect(within(screen.getByTestId("tile-rec")).getByTitle(/isn't proficient yet/)).toBeTruthy();
    const gapMark = within(card).getByLabelText(/Recursion · .*isn't proficient yet/);
    fireEvent.mouseEnter(gapMark.parentElement as HTMLElement);
    expect(within(screen.getByTestId("focus-gap-warning")).getByText(/isn't proficient yet/)).toBeTruthy();
    fireEvent.mouseLeave(gapMark.parentElement as HTMLElement);
    expect(screen.queryByTestId("focus-gap-warning")).toBeNull();
    // Hovering another tile used to re-render the card for it, reflowing the
    // roadmap under the pointer.
    fireEvent.mouseEnter(screen.getByTestId("tile-var"));
    expect(within(card).getByText("Recursion")).toBeTruthy();
    fireEvent.mouseLeave(screen.getByTestId("tile-var"));
    // A click is what moves the focus.
    fireEvent.click(screen.getByTestId("tile-var"));
    expect(within(screen.getByTestId("focus-card")).getByText("Variables")).toBeTruthy();
  });

  it("the + beside the exam tabs opens the editor on a new row, ready to type", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Add exam or deadline" }));
    const dlg = screen.getByRole("dialog", { name: "Exams and deadlines" });
    const names = within(dlg).getAllByLabelText("Name") as HTMLInputElement[];
    expect(names.map(n => n.value)).toEqual(["Lab 5", "Exam 2", "Quiz 3", ""]);
    await waitFor(() => expect(document.activeElement).toBe(names.at(-1)));
    fireEvent.change(names.at(-1)!, { target: { value: "Final" } });
    fireEvent.click(within(dlg).getByText("Save Dates"));
    await waitFor(() => expect(api.saveAssignments).toHaveBeenCalledWith(
      "u1", [{ title: "Final", course_id: "c1", due_date: iso(15), assignment_type: "exam" }], // a week out
    ));
    expect(api.deleteAssignment).not.toHaveBeenCalled();
  });

  it("Exams and Deadlines writes through the calendar endpoints", async () => {
    renderHub();
    await hubLoaded();
    // The dates editor, for changing what is there: the bell's Manage Dates.
    fireEvent.click(screen.getByLabelText(/^Upcoming deadlines, /));
    fireEvent.click(screen.getByText("Manage Dates"));
    const dlg = screen.getByRole("dialog", { name: "Exams and deadlines" });
    const names = within(dlg).getAllByLabelText("Name") as HTMLInputElement[];
    expect(names.map(n => n.value)).toEqual(["Lab 5", "Exam 2", "Quiz 3"]);
    fireEvent.change(names[1], { target: { value: "Exam Two" } });
    fireEvent.click(within(dlg).getAllByLabelText("Remove")[0]);
    fireEvent.click(within(dlg).getByText("+ Add Exam or Deadline"));
    const fresh = within(dlg).getAllByLabelText("Name").at(-1) as HTMLInputElement;
    fireEvent.change(fresh, { target: { value: "Final" } });
    fireEvent.click(within(dlg).getByText("Save Dates"));
    await waitFor(() => expect(api.saveAssignments).toHaveBeenCalled());
    expect(api.deleteAssignment).toHaveBeenCalledWith("hw", "u1");
    expect(api.updateAssignment).toHaveBeenCalledWith("e2", "u1", { title: "Exam Two" });
    expect(api.saveAssignments).toHaveBeenCalledWith("u1", [{ title: "Final", course_id: "c1", due_date: iso(15), assignment_type: "exam" }]);
  });

  it("saving dates never deletes rows the modal never showed (opened before they loaded)", async () => {
    let release!: () => void;
    const loaded = vi.mocked(api.getAllAssignments).getMockImplementation()!;
    vi.mocked(api.getAllAssignments).mockImplementationOnce(
      (...args) => new Promise(res => { release = () => res(loaded(...args)); }),
    );
    renderHub();
    // Open the modal while the course's assignments are still in flight.
    fireEvent.click(await screen.findByLabelText(/^Upcoming deadlines, /));
    fireEvent.click(screen.getByText("Manage Dates"));
    const dlg = screen.getByRole("dialog", { name: "Exams and deadlines" });
    expect(within(dlg).queryAllByLabelText("Name")).toHaveLength(0);
    release();
    await hubLoaded(); // the list arrives under the open modal
    fireEvent.click(within(dlg).getByText("+ Add Exam or Deadline"));
    fireEvent.change(within(dlg).getAllByLabelText("Name").at(-1)!, { target: { value: "Final" } });
    fireEvent.click(within(dlg).getByText("Save Dates"));
    await waitFor(() => expect(api.saveAssignments).toHaveBeenCalled());
    expect(api.deleteAssignment).not.toHaveBeenCalled();
    expect(api.updateAssignment).not.toHaveBeenCalled();
  });

  it("Recent Activity shows four rows; Show all opens the full list in a modal", async () => {
    vi.mocked(listAttempts).mockResolvedValue({
      total: 6, limit: 100, offset: 0,
      attempts: [1, 2, 3, 4, 5, 6].map(n => ({
        quiz_id: `a${n}`, status: "completed", concept_node_id: "rec", concept_name: `Topic ${n}`, course_id: "c1",
        score: 6, total: 10, difficulty: "medium", mastery_before: null, mastery_after: null, p_delta: null,
        // All later than the fixture's flashcard review (Nov 8, 09:00), so the
        // four newest rows are quizzes.
        created_at: new Date(2026, 10, 8, 10, n).toISOString(), completed_at: new Date(2026, 10, 8, 10, 10 + n).toISOString(),
      })),
    } as never);
    renderHub();
    await hubLoaded();
    const rail = screen.getByRole("region", { name: "Recent activity" });
    const titlesIn = (el: HTMLElement) => within(el).queryAllByText(/^Topic \d Quiz$/).map(e => e.textContent);
    // Newest first, four of the six.
    await waitFor(() => expect(titlesIn(rail)).toEqual(["Topic 6 Quiz", "Topic 5 Quiz", "Topic 4 Quiz", "Topic 3 Quiz"]));
    const toggle = within(rail).getByRole("button", { name: /Show all 7/ }); // six quizzes + the fixture's flashcard review
    fireEvent.click(toggle);
    // The rail itself never grows: the full list is in a dialog.
    expect(titlesIn(rail)).toHaveLength(4);
    const dialog = screen.getByRole("dialog", { name: "Recent activity" });
    expect(titlesIn(dialog)).toHaveLength(6);
    expect(within(dialog).getByText("Loops")).toBeTruthy(); // the flashcard review too
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Recent activity" })).toBeNull();
    expect(titlesIn(rail)).toHaveLength(4);
  });

  it("Recent Activity offers no Show all when there are four rows or fewer", async () => {
    renderHub();
    await hubLoaded();
    expect(screen.queryByTestId("recent-toggle")).toBeNull();
  });

  it("the daily goal is changed with one tap on a preset", async () => {
    renderHub();
    // The target itself is the edit button; it opens the presets in its place.
    fireEvent.click(await screen.findByRole("button", { name: /Daily goal: 40 minutes/ }));
    const presets = screen.getByRole("radiogroup", { name: /Daily goal/ });
    expect(within(presets).getAllByRole("radio").map(r => r.textContent)).toEqual(["15", "30", "45", "60", "90"]);
    fireEvent.click(within(presets).getByRole("radio", { name: "60 minutes" }));
    await screen.findByRole("button", { name: /Daily goal: 60 minutes/ });
    expect(setStudyDailyGoal).toHaveBeenCalledWith("u1", 60);
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });

  it("any other number goes through the custom field", async () => {
    renderHub();
    fireEvent.click(await screen.findByRole("button", { name: /Daily goal: 40 minutes/ }));
    // 40 is not a preset, so the custom slot shows it as the current choice.
    const custom = screen.getByRole("button", { name: /Custom goal: 40 minutes/ });
    expect(custom.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(custom);
    const input = screen.getByLabelText("Daily goal in minutes") as HTMLInputElement;
    expect(input.value).toBe("40");
    fireEvent.change(input, { target: { value: "47" } });
    fireEvent.click(screen.getByRole("button", { name: "Set" }));
    await screen.findByRole("button", { name: /Daily goal: 47 minutes/ });
    expect(setStudyDailyGoal).toHaveBeenCalledWith("u1", 47);
  });

  it("Escape, or a press elsewhere, cancels a goal edit without saving", async () => {
    renderHub();
    fireEvent.click(await screen.findByRole("button", { name: /Daily goal: 40 minutes/ }));
    fireEvent.keyDown(screen.getByRole("radiogroup"), { key: "Escape" });
    expect(screen.queryByRole("radiogroup")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Daily goal: 40 minutes/ }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("radiogroup")).toBeNull();
    expect(screen.getByRole("button", { name: /Daily goal: 40 minutes/ })).toBeTruthy();
    expect(setStudyDailyGoal).not.toHaveBeenCalled();
  });
});

/** Pick a course in the header's dropdown. */
const pickCourse = (code: string) => {
  fireEvent.click(screen.getAllByRole("button").find(b => b.getAttribute("aria-haspopup") === "listbox")!);
  fireEvent.click(screen.getByRole("option", { name: new RegExp(code) }));
};
const roadmapText = (text: string | RegExp) => within(screen.getByLabelText("Roadmap")).queryByText(text);
/** A refresh that stays in flight until the test lands it. */
const pendingRefresh = () => {
  let land!: (topics: unknown[]) => void;
  vi.mocked(refreshTopicChecklist).mockReturnValue(
    new Promise(res => { land = topics => res(withLinks({ topics, needs_refresh: false })); }) as never,
  );
  return (topics: unknown[]) => act(async () => { land(topics); });
};

describe("StudyHub generates the course's topic outline", () => {
  it("asks for it once when the read says it needs generating, and uses it when it lands", async () => {
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: [], needs_refresh: true }) as never);
    const land = pendingRefresh();
    renderHub();
    // What the read returned shows first: the fallback columns.
    await hubLoaded();
    await waitFor(() => expect(roadmapText("Foundations")).toBeTruthy());
    await waitFor(() => expect(refreshTopicChecklist).toHaveBeenCalledTimes(1));
    expect(refreshTopicChecklist).toHaveBeenCalledWith("u1", "c1", undefined);
    expect(roadmapText("Programming Fundamentals")).toBeNull();
    await land(CATEGORISED);
    expect(roadmapText("Programming Fundamentals")).toBeTruthy();
    expect(roadmapText("Control Flow")).toBeTruthy();
    expect(roadmapText("Foundations")).toBeNull();
    expect(refreshTopicChecklist).toHaveBeenCalledTimes(1);
  });

  it("does not ask when the course's outline is current", async () => {
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: CATEGORISED, needs_refresh: false }) as never);
    renderHub();
    await hubLoaded();
    await waitFor(() => expect(roadmapText("Programming Fundamentals")).toBeTruthy());
    expect(refreshTopicChecklist).not.toHaveBeenCalled();
  });

  it("does not ask when there is no outline and nothing to generate one from", async () => {
    // The beforeEach read: no topics, and `needs_refresh` false (no sources).
    renderHub();
    await hubLoaded();
    await waitFor(() => expect(roadmapText("Foundations")).toBeTruthy());
    expect(refreshTopicChecklist).not.toHaveBeenCalled();
  });

  it("a failed generation is silent, keeps what the read returned, and is not retried", async () => {
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: CATEGORISED, needs_refresh: true }) as never);
    vi.mocked(refreshTopicChecklist).mockRejectedValue(
      Object.assign(new Error("Please wait before generating another checklist."), { status: 429 }),
    );
    renderHub({ courses: [COURSE, COURSE2] });
    await hubLoaded();
    await waitFor(() => expect(console.error).toHaveBeenCalledWith("study checklist refresh failed", expect.anything()));
    // The stale outline the read returned is still what the roadmap shows.
    expect(roadmapText("Programming Fundamentals")).toBeTruthy();
    expect(screen.getByTestId("readiness-pct").textContent).toBe("47%");
    // A toast is the only `status` once the skeleton is gone.
    expect(screen.queryByRole("status")).toBeNull();
    // The effect re-running (away and back) reads again but does not ask again.
    pickCourse("MA225");
    pickCourse("CS101");
    await waitFor(() => expect(vi.mocked(getTopicChecklist).mock.calls.map(c => c[1])).toEqual(["c1", "c2", "c1"]));
    await waitFor(() => expect(roadmapText("Programming Fundamentals")).toBeTruthy());
    expect(refreshTopicChecklist).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("status")).toBeNull();
  });

  describe("across a course switch", () => {
    beforeEach(() => {
      // Only CS101 has an outline to generate. Calculus has two concepts of its own.
      vi.mocked(getTopicChecklist).mockImplementation(
        async (_u: string, cid: string) => withLinks({ topics: [], needs_refresh: cid === "c1" }) as never,
      );
      vi.mocked(api.getGraph).mockResolvedValue({
        nodes: [
          node("var", "Variables", "mastered", 0.96),
          node("loop", "Loops", "learning", 0.6),
          { ...node("lim", "Limits", "learning", 0.5), course_id: "c2" },
          { ...node("der", "Derivatives", "unexplored", 0), course_id: "c2" },
        ],
        edges: [], stats: {},
      });
    });

    it("the next course's roadmap waits for ITS outline instead of flashing the fallback", async () => {
      let landC2!: (topics: unknown[]) => void;
      const c2Read = new Promise(res => { landC2 = topics => res(withLinks({ topics, needs_refresh: false })); });
      vi.mocked(getTopicChecklist).mockImplementation(
        async (_u: string, cid: string) => (cid === "c2" ? c2Read : withLinks({ topics: [], needs_refresh: false })) as never,
      );
      renderHub({ courses: [COURSE, COURSE2] });
      await hubLoaded();
      await waitFor(() => expect(roadmapText("Foundations")).toBeTruthy());
      pickCourse("MA225");
      // The graph is per SEMESTER, so Calculus's concepts are already in hand
      // the moment the course changes — but the columns they belong in are
      // not. The roadmap stays empty rather than stacking every concept under
      // the layer fallback and renaming them a moment later.
      //
      // Asserted WITHOUT waiting: readiness is derived during render, so there
      // is no first render where the new course is paired with the previous
      // course's outline. A flag set in an effect would pass `waitFor` and
      // still have drawn the fallback once.
      expect(roadmapText("Foundations")).toBeNull();
      expect(roadmapText("Core Methods")).toBeNull();
      expect(screen.queryByTestId("tile-lim")).toBeNull();
      // And it does not claim the course HAS no concepts while it is reading.
      expect(roadmapText(/will appear here/)).toBeNull();
      // The course picker is still there to switch again with.
      expect(screen.getAllByRole("button").some(b => b.getAttribute("aria-haspopup") === "listbox")).toBe(true);
      await act(async () => { landC2([]); });
      await waitFor(() => expect(screen.getByTestId("tile-lim")).toBeTruthy());
      expect(roadmapText("Foundations")).toBeTruthy();
    });

    it("back on a course before the other's outline came in, it shows its own outline, never the fallback", async () => {
      let landC1!: () => void;
      let c1Reads = 0;
      vi.mocked(getTopicChecklist).mockImplementation(async (_u: string, cid: string) => {
        if (cid === "c2") return new Promise(() => {}) as never; // never answers
        c1Reads += 1;
        if (c1Reads === 1) return withLinks({ topics: CATEGORISED, needs_refresh: false }) as never;
        return new Promise(res => { landC1 = () => res(withLinks({ topics: CATEGORISED, needs_refresh: false })); }) as never;
      });
      renderHub({ courses: [COURSE, COURSE2] });
      await hubLoaded();
      await waitFor(() => expect(roadmapText("Programming Fundamentals")).toBeTruthy());
      pickCourse("MA225");
      pickCourse("CS101");
      // Calculus's read never settled, and CS101 is being read again. The
      // outline in hand is still CS101's own, so it shows; nothing is drawn
      // under the layer fallback as if CS101 had no categories.
      expect(roadmapText("Foundations")).toBeNull();
      expect(roadmapText("Programming Fundamentals")).toBeTruthy();
      await act(async () => landC1());
      expect(roadmapText("Programming Fundamentals")).toBeTruthy();
      expect(roadmapText("Foundations")).toBeNull();
    });

    it("an outline that lands after the student left its course is not applied to the next one", async () => {
      const land = pendingRefresh();
      renderHub({ courses: [COURSE, COURSE2] });
      await waitFor(() => expect(refreshTopicChecklist).toHaveBeenCalledTimes(1));
      pickCourse("MA225");
      await screen.findByTestId("tile-lim");
      // Shaped so that it WOULD rename Calculus's columns if it were applied.
      await land([
        topic("leak", "Leaked Unit", null, null),
        topic("t-lim", "Limits", "leak", "lim"),
        topic("t-der", "Derivatives", "leak", "der"),
      ]);
      expect(roadmapText("Leaked Unit")).toBeNull();
      expect(roadmapText("Foundations")).toBeTruthy();
      expect(refreshTopicChecklist).toHaveBeenCalledTimes(1); // Calculus needed none
    });

    it("coming back while it is still generating picks up that attempt instead of starting another", async () => {
      const land = pendingRefresh();
      renderHub({ courses: [COURSE, COURSE2] });
      await waitFor(() => expect(refreshTopicChecklist).toHaveBeenCalledTimes(1));
      pickCourse("MA225");
      await screen.findByTestId("tile-lim");
      pickCourse("CS101");
      await screen.findByTestId("tile-var");
      await waitFor(() => expect(vi.mocked(getTopicChecklist).mock.calls.map(c => c[1])).toEqual(["c1", "c2", "c1"]));
      await land([
        topic("basics", "Basics", null, null),
        topic("t-var", "Variables", "basics", "var"),
        topic("t-loop", "Loops", "basics", "loop"),
      ]);
      await waitFor(() => expect(roadmapText("Basics")).toBeTruthy());
      expect(refreshTopicChecklist).toHaveBeenCalledTimes(1);
    });
  });
});

describe("StudyHub readiness follows the selected exam", () => {
  const squares = () => within(within(screen.getByLabelText("Readiness")).getByRole("group", { name: "Concepts" })).getAllByRole("button");
  const legend = () => ["Mastered", "Learning", "Struggling", "Not Started"]
    .map(l => screen.getByRole("button", { name: new RegExp(`^\\d+\\s*${l}$`) }).textContent);

  beforeEach(() => {
    // Loops gained 10 points this week; nothing else moved.
    vi.mocked(api.getGraph).mockResolvedValue({
      nodes: [
        node("var", "Variables", "mastered", 0.96),
        { ...node("loop", "Loops", "learning", 0.6), mastery_events: [{ delta: 0.1, created_at: new Date(2026, 10, 6).toISOString() }] },
        node("rec", "Recursion", "struggling", 0.3),
        node("arr", "Arrays", "unexplored", 0),
      ],
      edges: [
        { source: "var", target: "loop", relationship_type: "prerequisite" },
        { source: "loop", target: "rec", relationship_type: "prerequisite" },
      ],
      stats: {},
    });
  });

  it("an exam the outline links to concepts is measured on those concepts only", async () => {
    // Exam 2 is on Loops and Recursion (and on a topic the graph never matched).
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: [
      topic("fundamentals", "Programming Fundamentals", null, null),
      topic("control-flow", "Control Flow", null, null),
      topic("t-var", "Variables", "fundamentals", "var"),
      topic("t-arr", "Arrays", "fundamentals", "arr"),
      topic("t-loop", "Loops", "control-flow", "loop", ["e2"]),
      topic("t-rec", "Recursion", "control-flow", "rec", ["e2"]),
      topic("t-big-o", "Big-O", "control-flow", null, ["e2"]),
    ], needs_refresh: false }) as never);
    renderHub();
    await hubLoaded();
    expect(await pickExam2()).toBeTruthy();
    // The outline links concepts to it, so there is no caveat to show.
    await waitFor(() => expect(unlinkedNote()).toBeNull());
    // mean of 60 and 30, not of all four (47)
    expect(screen.getByTestId("readiness-pct").textContent).toBe("45%");
    // 10 points over two concepts, not over four (+3%)
    expect(screen.getByText("+5% this week")).toBeTruthy();
    expect(squares()).toHaveLength(2);
    expect(legend()).toEqual(["0 Mastered", "1 Learning", "1 Struggling", "0 Not Started"]);

    // The roadmap is the exam's two concepts, Up Next is one of them
    // (Recursion), and the legend still filters the roadmap.
    for (const id of ["loop", "rec"]) expect(screen.getByTestId(`tile-${id}`)).toBeTruthy();
    for (const id of ["var", "arr"]) expect(screen.queryByTestId(`tile-${id}`)).toBeNull();
    expect(within(screen.getByTestId("focus-card")).getByText("Recursion")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^1\s*Learning$/ }));
    expect(screen.getByTestId("tile-loop").dataset.dim).toBeUndefined();
    expect(screen.getByTestId("tile-rec").dataset.dim).toBe("true");

    // Quiz 3 has nothing linked: the course's number, under QUIZ 3's name.
    expect(unlinkedNote()).toBeNull();
    fireEvent.click(screen.getByRole("tab", { name: /Quiz 3/ }));
    expect(screen.getByText("Ready for Quiz 3")).toBeTruthy();
    expect(unlinkedNote()!.textContent).toBe("No topics are linked to Quiz 3 yet.");
    expect(screen.queryByText("Ready for Exam 2")).toBeNull();
    expect(screen.getByTestId("readiness-pct").textContent).toBe("47%");
    expect(screen.getByText("+3% this week")).toBeTruthy();
    expect(squares()).toHaveLength(4);
    expect(legend()).toEqual(["1 Mastered", "1 Learning", "1 Struggling", "1 Not Started"]);
    for (const id of ["var", "loop", "rec", "arr"]) expect(screen.getByTestId(`tile-${id}`)).toBeTruthy();
  });

  it("an exam with no linked concept shows the course's readiness under THAT EXAM's name", async () => {
    // The outline exists, but only Quiz 3 has concepts; Exam 2's one topic
    // never matched a graph node.
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: [
      topic("t-loop", "Loops", null, "loop", ["q1"]),
      topic("t-big-o", "Big-O", null, null, ["e2"]),
    ], needs_refresh: false }) as never);
    renderHub();
    expect(await hubLoaded()).toBeTruthy();
    await pickExam2();
    expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Exam 2Wed, Nov 18");
    await waitFor(() => expect(unlinkedNote()!.textContent).toBe("No topics are linked to Exam 2 yet."));
    expect(screen.getByTestId("readiness-pct").textContent).toBe("47%"); // mean of 96, 60, 30, 0
    expect(squares()).toHaveLength(4);
    expect(legend()).toEqual(["1 Mastered", "1 Learning", "1 Struggling", "1 Not Started"]);
  });

  it("names the exam over no figure, and Up Next waits, until the outline that says what it covers is in", async () => {
    let land!: () => void;
    vi.mocked(getTopicChecklist).mockReturnValue(new Promise(res => {
      land = () => res(withLinks({ topics: [
        topic("t-loop", "Loops", null, "loop", ["e2"]),
        topic("t-rec", "Recursion", null, "rec", ["e2"]),
      ], needs_refresh: false }));
    }) as never);
    renderHub();
    expect(await hubLoaded()).toBeTruthy();
    // All concepts is the whole course: it needs no outline to say what it covers.
    expect(screen.getByTestId("readiness-pct").textContent).toBe("47%");
    await pickExam2();
    // Not the whole course's 47% under the exam's name, nor a note that
    // nothing is linked to it: the outline that would say is still being read.
    expect(screen.getByTestId("readiness-pct").textContent).toBe("–");
    expect(unlinkedNote()).toBeNull();
    expect(screen.queryByTestId("focus-card")).toBeNull();
    expect(screen.getByTestId("focus-pending")).toHaveAttribute("aria-busy", "true");

    await act(async () => land());
    await waitFor(() => expect(screen.getByTestId("readiness-pct").textContent).toBe("45%")); // mean of 60 and 30
    expect(unlinkedNote()).toBeNull();
    expect(within(screen.getByTestId("focus-card")).getByText("Recursion")).toBeTruthy();
    expect(screen.queryByTestId("focus-pending")).toBeNull();
  });
});

describe("StudyHub's roadmap and Up Next follow the selected exam", () => {
  const ALL = ["var", "loop", "rec", "arr"];
  /** The concepts on the roadmap, in reading order. */
  const tiles = () =>
    within(screen.getByLabelText("Roadmap")).queryAllByTestId(/^tile-(?!actions-)/).map(t => t.getAttribute("data-testid")!.slice(5));
  /** Whether a tile's concept is selected: its select button's pressed state
   *  (the tile itself is not a control; it also holds the "..." button). */
  const pressed = (id: string) => screen.getByTestId(`study-tile-select-${id}`).getAttribute("aria-pressed");
  /** Each column's name and "mastered/total". */
  const columns = () =>
    [...screen.getByLabelText("Roadmap").querySelectorAll('[data-flip^="col:"]')].map(col => col.firstElementChild!.firstElementChild!.textContent);
  /** Nothing of a tab change is left on the roadmap: no copy of a tile that went, no pinned transform or height. */
  const settled = () => {
    const roadmap = screen.getByLabelText("Roadmap");
    expect(roadmap.querySelectorAll("[inert], [aria-hidden='true'][style*='absolute']")).toHaveLength(0);
    for (const el of roadmap.querySelectorAll<HTMLElement>("[data-flip]")) expect(twStyle(el).transform).toBe("");
    expect(twStyle(roadmap.querySelector<HTMLElement>("[data-flip]")!.parentElement!).height).toBe("");
  };
  /** An outline that puts `onExam2` on Exam 2 and nothing on Quiz 3. */
  const linkExam2 = (...onExam2: string[]) =>
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({
      topics: ALL.map(id => topic(`t-${id}`, id, null, id, onExam2.includes(id) ? ["e2"] : [])),
      needs_refresh: false,
    }) as never);

  it("shows only the concepts the exam covers, and says how many", async () => {
    linkExam2("loop", "rec");
    renderHub();
    await pickExam2();
    expect(screen.getByTestId("roadmap-exam-caption").textContent).toBe("2 concepts on Exam 2");
    expect(tiles()).toEqual(["loop", "rec"]);
    // Variables' column has nothing on the exam, so it is not shown; the two
    // that are count what they show (the fallback layers: one concept each).
    expect(columns()).toEqual(["Core Methods0/1", "Building On0/1"]);
    settled();
    // What is shown still works as before.
    fireEvent.click(screen.getByTestId("tile-loop"));
    expect(within(screen.getByTestId("focus-card")).getByText("Loops")).toBeTruthy();
    fireEvent.click(screen.getByTestId("tile-actions-rec"));
    expect(within(screen.getByTestId("tile-rec")).getByRole("menu")).toBeTruthy();
  });

  it("counts one covered concept in the singular", async () => {
    linkExam2("loop");
    renderHub();
    await pickExam2();
    expect(screen.getByTestId("roadmap-exam-caption").textContent).toBe("1 concept on Exam 2");
    expect(tiles()).toEqual(["loop"]);
  });

  it("changes the set with the tab, and shows the whole course for an exam with nothing linked", async () => {
    linkExam2("loop", "rec");
    renderHub();
    await pickExam2();
    expect(tiles()).toEqual(["loop", "rec"]);
    // Quiz 3 has nothing linked: every concept, no caption, and a note that says why.
    fireEvent.click(screen.getByRole("tab", { name: /Quiz 3/ }));
    expect(tiles()).toEqual(["arr", "var", "loop", "rec"]); // by depth, then name
    expect(columns()).toEqual(["Foundations1/2", "Core Methods0/1", "Building On0/1"]);
    expect(screen.queryByTestId("roadmap-exam-caption")).toBeNull();
    expect(screen.getByTestId("readiness-unlinked-note").textContent).toBe("No topics are linked to Quiz 3 yet.");
    expect(screen.getByText("Ready for Quiz 3")).toBeTruthy();
    expect(screen.queryByTestId("focus-fallback-note")).toBeNull();
    // Reduced motion (this suite's matchMedia): the new roadmap is simply there.
    settled();
    // Back on Exam 2 it is cut down again, in the same commit.
    fireEvent.click(screen.getByRole("tab", { name: /Exam 2/ }));
    expect(tiles()).toEqual(["loop", "rec"]);
    expect(screen.queryByTestId("readiness-unlinked-note")).toBeNull();
    settled();
  });

  it("a selected concept does not outlive a change to an exam it is not on", async () => {
    linkExam2("loop", "rec");
    renderHub();
    await pickExam2();
    fireEvent.click(screen.getByRole("tab", { name: /Quiz 3/ }));
    fireEvent.click(screen.getByTestId("tile-var"));
    expect(pressed("var")).toBe("true");
    expect(within(screen.getByTestId("focus-card")).getByText("Variables")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Exam 2/ }));
    expect(screen.queryByTestId("tile-var")).toBeNull();
    // Up Next is the exam's queue again, not the concept that is no longer shown.
    expect(within(screen.getByTestId("focus-card")).getByText("Up Next")).toBeTruthy();
    expect(within(screen.getByTestId("focus-card")).getByText("Recursion")).toBeTruthy();
    expect(tiles().map(pressed)).toEqual(["false", "false"]);
  });

  it("an exam already sat scopes the page like one ahead, and is worded as coverage", async () => {
    // Exam 1 was a week ago. The server lists only upcoming work under a
    // topic's `assessments`, so a past exam is linked through `assessment_ids`.
    const before = await vi.mocked(api.getAllAssignments).getMockImplementation()!("u1");
    vi.mocked(api.getAllAssignments).mockResolvedValue({ assignments: [
      ...before.assignments,
      { id: "e1", user_id: "u1", title: "Exam 1", due_date: iso(1), assignment_type: "exam", course_id: "c1" },
    ] });
    const on: Record<string, string[]> = { var: ["e1"], loop: ["e1", "e2"], rec: ["e2"], arr: [] };
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({
      topics: ALL.map(id => ({ ...topic(`t-${id}`, id, null, id, on[id].filter(e => e === "e2")), assessment_ids: on[id] })),
      needs_refresh: false,
    }) as never);
    renderHub();
    // The default tab is All concepts; a student picks the exam ahead first.
    await hubLoaded();
    await pickExam2();
    expect(tiles()).toEqual(["loop", "rec"]);
    fireEvent.click(screen.getByRole("tab", { name: /Exam 1/ }));
    expect(screen.getByText("Exam 1 coverage")).toBeTruthy();
    expect(screen.queryByText(/^Ready for/)).toBeNull();
    expect(screen.queryByTestId("readiness-unlinked-note")).toBeNull();
    expect(screen.getByTestId("readiness-pct").textContent).toBe("78%"); // mean of 96 and 60
    expect(screen.getByTestId("roadmap-exam-caption").textContent).toBe("2 concepts on Exam 1");
    expect(tiles()).toEqual(["var", "loop"]);
    // Up Next is Loops, the one concept on it still to master.
    expect(within(screen.getByTestId("focus-card")).getByText("Loops")).toBeTruthy();
  });

  it("shows the whole course when no exam is selected at all", async () => {
    vi.mocked(api.getAllAssignments).mockResolvedValue({ assignments: [] });
    linkExam2("loop", "rec");
    renderHub();
    await screen.findByText("CS101 Mastery");
    expect(screen.queryByTestId("roadmap-exam-caption")).toBeNull();
    expect(screen.queryByTestId("readiness-unlinked-note")).toBeNull();
    expect(tiles()).toEqual(["arr", "var", "loop", "rec"]); // by depth, then name
  });

  it("Up Next is queued from the exam's concepts, and its actions start on that concept", async () => {
    // Over the whole course Recursion (struggling) is first. It is not on Exam 2.
    linkExam2("loop", "arr");
    renderHub();
    await pickExam2();
    const card = () => screen.getByTestId("focus-card");
    expect(within(card()).getByText("Up Next")).toBeTruthy();
    expect(within(card()).getByText("Loops")).toBeTruthy();
    expect(within(card()).queryByText("Recursion")).toBeNull();
    expect(within(card()).getByRole("link", { name: "Start quiz" }).getAttribute("href")).toContain("concept=loop");
    expect(within(card()).getByRole("link", { name: "Review 1 flashcard" }).getAttribute("href"))
      .toBe("/flashcards?course=c1&concepts=Loops&start=1");
    expect(screen.queryByTestId("focus-fallback-note")).toBeNull();
    // The roadmap's "Next" mark is the same concept.
    expect(within(screen.getByTestId("tile-loop")).getByText("Next")).toBeTruthy();

    // Quiz 3 has nothing linked, so its Up Next is the course's: Recursion.
    fireEvent.click(screen.getByRole("tab", { name: /Quiz 3/ }));
    expect(within(card()).getByText("Recursion")).toBeTruthy();
    expect(within(card()).getByRole("link", { name: "Start quiz" }).getAttribute("href")).toContain("concept=rec");
    expect(within(screen.getByTestId("tile-rec")).getByText("Next")).toBeTruthy();
    expect(within(screen.getByTestId("tile-loop")).queryByText("Next")).toBeNull();
    expect(screen.queryByTestId("focus-fallback-note")).toBeNull();
  });

  it("says so when everything on the exam is mastered and Up Next is the rest of the course", async () => {
    linkExam2("var"); // Variables is mastered
    renderHub();
    await pickExam2();
    const card = screen.getByTestId("focus-card");
    expect(screen.getByTestId("focus-fallback-note").textContent)
      .toBe("Everything on Exam 2 is proficient. From the rest of the course:");
    expect(within(card).getByTestId("focus-fallback-note")).toBeTruthy();
    expect(within(card).getByText("Up Next")).toBeTruthy();
    expect(within(card).getByText("Recursion")).toBeTruthy();
    // The roadmap is the exam's one concept; what is up next is not on it.
    expect(tiles()).toEqual(["var"]);
    // A clicked concept is not "from the rest of the course"; the line keeps
    // its first half, so the block does not change height.
    fireEvent.click(screen.getByTestId("tile-var"));
    expect(within(screen.getByTestId("focus-card")).getByText("Variables")).toBeTruthy();
    expect(screen.getByTestId("focus-fallback-note").textContent).toBe("Everything on Exam 2 is proficient.");
  });

  describe("one change, not a replay", () => {
    const legendCounts = () => ["Mastered", "Learning", "Struggling", "Not Started"]
      .map(l => screen.getByRole("button", { name: new RegExp(`^\\d+\\s*${l}$`) }).textContent);
    /** Exam 1 (past) is on Variables and Loops, Exam 2 on Loops and Recursion, Quiz 3 on nothing. */
    const threeTabs = async () => {
      const before = await vi.mocked(api.getAllAssignments).getMockImplementation()!("u1");
      vi.mocked(api.getAllAssignments).mockResolvedValue({ assignments: [
        ...before.assignments,
        { id: "e1", user_id: "u1", title: "Exam 1", due_date: iso(1), assignment_type: "exam", course_id: "c1" },
      ] });
      const on: Record<string, string[]> = { var: ["e1"], loop: ["e1", "e2"], rec: ["e2"], arr: [] };
      vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({
        topics: ALL.map(id => ({ ...topic(`t-${id}`, id, null, id), assessment_ids: on[id] })),
        needs_refresh: false,
      }) as never);
    };
    const tab = (name: RegExp) => fireEvent.click(screen.getByRole("tab", { name }));

    it("a change of exam keeps the band and the Up Next block on the page, with the new exam's values", async () => {
      await threeTabs();
      renderHub();
      await hubLoaded();
      const section = screen.getByLabelText("Readiness");
      const figure = screen.getByTestId("readiness-pct");
      const card = screen.getByTestId("focus-card");
      expect(figure.textContent).toBe("47%");

      // From All concepts to an exam is a change of exam too.
      await pickExam2();
      expect(screen.getByLabelText("Readiness")).toBe(section);
      expect(screen.getByTestId("readiness-pct")).toBe(figure);
      expect(screen.getByTestId("focus-card")).toBe(card);
      expect(figure.textContent).toBe("45%");
      expect(screen.queryByText(COURSE_READINESS)).toBeNull();
      expect(legendCounts()).toEqual(["0 Mastered", "1 Learning", "1 Struggling", "0 Not Started"]);

      tab(/Exam 1/);
      // The same nodes, not a new band that replays its entrance.
      expect(screen.getByLabelText("Readiness")).toBe(section);
      expect(screen.getByTestId("readiness-pct")).toBe(figure);
      expect(screen.getByTestId("focus-card")).toBe(card);
      // Reduced motion (this suite): the new values are there at once.
      expect(figure.textContent).toBe("78%");
      expect(screen.getByText("Exam 1 coverage")).toBeTruthy();
      expect(screen.queryByText("Ready for Exam 2")).toBeNull();
      expect(legendCounts()).toEqual(["1 Mastered", "1 Learning", "0 Struggling", "0 Not Started"]);
      expect(within(card).getByText("Loops")).toBeTruthy();
      expect(within(card).queryByText("Recursion")).toBeNull();

      tab(/Quiz 3/);
      expect(screen.getByTestId("readiness-pct")).toBe(figure);
      expect(figure.textContent).toBe("47%");
      expect(screen.getByText("Ready for Quiz 3")).toBeTruthy();
      expect(legendCounts()).toEqual(["1 Mastered", "1 Learning", "1 Struggling", "1 Not Started"]);

      // And back to the whole course, on the same nodes.
      tab(/All concepts/);
      expect(screen.getByTestId("readiness-pct")).toBe(figure);
      expect(figure.textContent).toBe("47%");
      expect(screen.getByText(COURSE_READINESS)).toBeTruthy();
      expect(screen.queryByTestId("readiness-unlinked-note")).toBeNull();
      // Nothing of the switch is left in the band or the block either.
      expect(section.querySelectorAll("[inert]")).toHaveLength(0);
      expect(twStyle(section).height).toBe("");
    });

    it("clicking through the tabs quickly ends on the last one's values", async () => {
      await threeTabs();
      renderHub();
      await hubLoaded();
      // No waiting in between: each click lands before the last has settled.
      tab(/Exam 2/);
      tab(/Exam 1/);
      tab(/Quiz 3/);
      tab(/All concepts/);
      tab(/Exam 2/);
      tab(/Exam 1/);
      expect(screen.getByRole("tab", { selected: true }).textContent).toBe("Exam 1Sun, Nov 1");
      expect(screen.getByTestId("readiness-pct").textContent).toBe("78%");
      expect(screen.getByText("Exam 1 coverage")).toBeTruthy();
      expect(legendCounts()).toEqual(["1 Mastered", "1 Learning", "0 Struggling", "0 Not Started"]);
      expect(tiles()).toEqual(["var", "loop"]);
      expect(screen.getByTestId("roadmap-exam-caption").textContent).toBe("2 concepts on Exam 1");
      expect(within(screen.getByTestId("focus-card")).getByText("Loops")).toBeTruthy();
      // One line under one tab, one of each label, no copies left anywhere.
      expect(document.querySelectorAll("[data-tab-line]")).toHaveLength(1);
      expect(document.querySelectorAll("[inert]")).toHaveLength(0);
      expect(screen.getAllByText(/coverage$|^Ready for|Readiness$| Mastery$/)).toHaveLength(1);
      settled();
    });

    it("a change of COURSE still replaces the band (the page turns)", async () => {
      vi.mocked(api.getGraph).mockResolvedValue({
        nodes: [
          node("var", "Variables", "mastered", 0.96),
          { ...node("lim", "Limits", "learning", 0.5), course_id: "c2" },
        ],
        edges: [], stats: {},
      });
      renderHub({ courses: [COURSE, COURSE2] });
      await hubLoaded();
      const section = screen.getByLabelText("Readiness");
      const figure = screen.getByTestId("readiness-pct");
      pickCourse("MA225");
      await screen.findByTestId("tile-lim");
      expect(screen.getByLabelText("Readiness")).not.toBe(section);
      expect(screen.getByTestId("readiness-pct")).not.toBe(figure);
      expect(screen.getByTestId("readiness-pct").textContent).toBe("50%");
    });
  });

  it("Quick Reviews are the same list on every tab", async () => {
    linkExam2("loop");
    renderHub();
    await hubLoaded();
    const names = () => {
      const row = screen.getByRole("button", { name: /2 quick reviews/ });
      fireEvent.click(row);
      const list = screen.getByRole("region", { name: "Quick reviews" });
      const found = ["Variables", "Loops", "Recursion", "Arrays"].filter(n => within(list).queryByText(n));
      expect(within(list).getByText("~ 4 min · CS101")).toBeTruthy();
      fireEvent.click(row); // the row closes what it opened
      return found;
    };
    expect(names()).toEqual(["Loops", "Recursion"]); // All concepts
    // Recursion is not on Exam 2, and is still in the list there.
    await pickExam2();
    expect(names()).toEqual(["Loops", "Recursion"]);
    fireEvent.click(screen.getByRole("tab", { name: /Quiz 3/ }));
    expect(names()).toEqual(["Loops", "Recursion"]);
  });
});

describe("StudyHub with motion on (a fake animation clock)", () => {
  type Fake = { el: HTMLElement; frames: Keyframe[]; timing: KeyframeAnimationOptions; cancelled: boolean; onfinish: null | (() => void); cancel: () => void };
  const phaseOf = (a: Fake) => ({ delay: a.timing.delay, duration: a.timing.duration });
  const fades = (a: Fake) => a.frames.some(f => "opacity" in f);
  const on = (el: Element) => anims.filter(a => a.el === el);
  let anims: Fake[];
  let frames: Map<number, FrameRequestCallback>;
  let clock: number;
  const realMatchMedia = window.matchMedia;
  /** Lets every animation and count that is running reach its end. */
  const finish = () => act(() => {
    clock += 1000;
    for (const a of anims.splice(0)) if (!a.cancelled) a.onfinish?.();
    const due = [...frames.values()];
    frames.clear();
    for (const cb of due) cb(clock);
  });
  const copies = () => [...document.querySelectorAll<HTMLElement>("[inert]")];
  const tab = (name: RegExp) => fireEvent.click(screen.getByRole("tab", { name }));

  beforeEach(async () => {
    anims = [];
    frames = new Map();
    clock = 0;
    let handle = 0;
    window.matchMedia = (() => ({ matches: false })) as unknown as typeof window.matchMedia;
    vi.spyOn(performance, "now").mockImplementation(() => clock);
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => { frames.set(++handle, cb); return handle; });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => { frames.delete(id); });
    HTMLElement.prototype.animate = function (this: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions) {
      const fake: Fake = { el: this, frames, timing, cancelled: false, onfinish: null, cancel() { fake.cancelled = true; } };
      anims.push(fake);
      return fake as unknown as Animation;
    } as unknown as typeof HTMLElement.prototype.animate;
    // Exam 1 (past) is on Variables and Loops, Exam 2 on Loops and Recursion.
    const before = await vi.mocked(api.getAllAssignments).getMockImplementation()!("u1");
    vi.mocked(api.getAllAssignments).mockResolvedValue({ assignments: [
      ...before.assignments,
      { id: "e1", user_id: "u1", title: "Exam 1", due_date: iso(1), assignment_type: "exam", course_id: "c1" },
    ] });
    const on: Record<string, string[]> = { var: ["e1"], loop: ["e1", "e2"], rec: ["e2"], arr: [] };
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({
      topics: Object.keys(on).map(id => ({ ...topic(`t-${id}`, id, null, id), assessment_ids: on[id] })),
      needs_refresh: false,
    }) as never);
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    window.matchMedia = realMatchMedia;
    delete (HTMLElement.prototype as unknown as Record<string, unknown>).animate;
  });

  it("mid-switch the old state is on its way out as copies no query or key press reaches; then it is gone", async () => {
    renderHub();
    await hubLoaded();
    await pickExam2();
    await finish(); // whatever the load and the pick set going
    expect(copies()).toEqual([]);
    expect(screen.getByTestId("readiness-pct").textContent).toBe("45%");

    tab(/Exam 1/);
    // The figure has not moved yet; the new label is in, the old one is a copy on its way out.
    expect(screen.getByTestId("readiness-pct").textContent).toBe("45%");
    const texts = copies().map(c => c.textContent);
    expect(texts).toContain("Ready for Exam 2");
    // Two legend counts changed (0 Mastered, 1 Struggling), Recursion's square
    // went, and so did the Up Next body and the roadmap column that held it.
    expect(copies()).toHaveLength(6);
    expect(texts.filter(t => t === "0" || t === "1")).toEqual(["0", "1"]);
    expect(copies().filter(c => c.getAttribute("aria-label") === "Recursion · Struggling")).toHaveLength(1);
    expect(texts.filter(t => t?.includes("Recursion")).length).toBe(2);
    expect(screen.getAllByText("Exam 1 coverage")).toHaveLength(1);
    // Recursion left the roadmap: its copy carries no test id, and the live tiles are the exam's.
    expect(copies().some(c => c.textContent?.includes("Recursion"))).toBe(true);
    expect(screen.queryByTestId("tile-rec")).toBeNull();
    expect(screen.getAllByTestId(/^tile-(?!actions-)/).map(t => t.getAttribute("data-testid"))).toEqual(["tile-var", "tile-loop"]);
    for (const copy of copies()) {
      expect(copy.getAttribute("aria-hidden")).toBe("true");
      expect(copy.outerHTML).not.toMatch(/data-testid|data-flip=/);
      // Everything old goes in the first part of the switch.
      expect(on(copy).map(phaseOf)).toEqual([HUB_OUT]);
    }
    // What takes its place comes in the second part: the label, the counts,
    // the Up Next body, in step; the roadmap's new column a beat behind.
    const label = screen.getByText("Exam 1 coverage");
    const body = screen.getByTestId("focus-card").querySelector('[data-flip^="focus-body:"]')!;
    expect(body.textContent).toContain("Loops");
    const mastered = screen.getByRole("button", { name: /^1\s*Mastered$/ }).querySelector("[data-flip]")!;
    for (const el of [label, body, mastered]) expect(on(el).map(phaseOf)).toEqual([HUB_IN]);
    const column = screen.getByTestId("tile-var").closest('[data-flip^="col:"]')!;
    expect(on(column).map(phaseOf)).toEqual([HUB_IN_LATE]);
    // No fade out is still going when a fade in begins, and all end with the switch.
    const out = anims.filter(a => fades(a) && a.el.hasAttribute("inert"));
    const coming = anims.filter(a => fades(a) && !a.el.hasAttribute("inert"));
    const end = (a: Fake) => Number(a.timing.delay) + Number(a.timing.duration);
    expect(Math.max(...out.map(end))).toBeLessThanOrEqual(Math.min(...coming.map(a => Number(a.timing.delay))));
    expect(new Set(coming.map(end))).toEqual(new Set([HUB_SWITCH_MS]));
    expect(coming.every(a => a.timing.fill === "backwards")).toBe(true);
    // The Up Next block itself only stays put: nothing fades or moves it.
    expect(on(screen.getByTestId("focus-card"))).toEqual([]);
    // Anything that slides does so for the whole length.
    for (const a of anims.filter(a => !fades(a))) expect(phaseOf(a)).toEqual(HUB_WHOLE);

    await finish();
    expect(copies()).toEqual([]);
    expect(screen.getByTestId("readiness-pct").textContent).toBe("78%");
    expect(screen.getAllByText("Exam 1 coverage")).toHaveLength(1);
    expect(screen.queryByText("Ready for Exam 2")).toBeNull();
  });

  it("clicking through the tabs without waiting settles on the last one, with nothing left over", async () => {
    renderHub();
    await hubLoaded();
    await pickExam2();
    await finish();
    tab(/Exam 1/);
    // Cut short at once, as if at 100ms: old half faded, new not yet showing.
    const first = [...anims];
    expect(first.filter(fades).length).toBeGreaterThan(5);
    tab(/Quiz 3/);
    // None of the first switch's fades is left running or waiting, so nothing
    // it touched can be stuck part-way; its copies are out of the page.
    expect(first.every(a => a.cancelled)).toBe(true);
    expect(first.filter(a => a.el.hasAttribute("inert")).every(a => !a.el.isConnected)).toBe(true);
    tab(/All concepts/);
    tab(/Exam 1/);
    // Every animation of the three switches that were cut short was cancelled.
    const lastSwitch = anims.filter(a => !a.cancelled);
    expect(anims.some(a => a.cancelled)).toBe(true);
    // Only the last switch's copies are in the page: one old label, not three.
    expect(copies().filter(c => /^Ready for|coverage$|Readiness$| Mastery$/.test(c.textContent ?? ""))).toHaveLength(1);
    expect(lastSwitch.length).toBeGreaterThan(0);
    await finish();
    expect(copies()).toEqual([]);
    expect(screen.getByTestId("readiness-pct").textContent).toBe("78%");
    expect(screen.getByText("Exam 1 coverage")).toBeTruthy();
    expect(screen.getAllByTestId(/^tile-(?!actions-)/).map(t => t.getAttribute("data-testid"))).toEqual(["tile-var", "tile-loop"]);
    expect(document.querySelectorAll("[data-tab-line]")).toHaveLength(1);
    expect(screen.getByRole("tab", { selected: true }).querySelector("[data-tab-line]")).toBeTruthy();
  });
});

describe("StudyHub shows only what its data backs", () => {
  it("Quick Reviews are named for the course they are picked over, and their time is an estimate", async () => {
    // The outline puts Loops on Exam 2, and Exam 2's tab is selected. The list
    // is still the whole course's (Loops and Recursion), so it says "CS101",
    // not "2 on Exam 2".
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: [topic("t-loop", "Loops", null, "loop", ["e2"])], needs_refresh: false }) as never);
    renderHub();
    await hubLoaded();
    await pickExam2();
    const row = screen.getByRole("button", { name: /2 quick reviews/ });
    expect(within(row).getByText("~ 4 min")).toBeTruthy();
    expect(row.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(row); // a disclosure: a click (or Enter) opens it, never a hover
    expect(row.getAttribute("aria-expanded")).toBe("true");
    const list = screen.getByRole("region", { name: "Quick reviews" });
    expect(within(list).getByText("~ 4 min · CS101")).toBeTruthy();
    expect(within(list).queryByText(/on Exam 2/)).toBeNull();
    expect(within(list).getByText("Loops")).toBeTruthy();
    expect(within(list).getByText("Recursion")).toBeTruthy();
  });

  it("Focus and Due Reviews follow learner-next due[]", async () => {
    const planned = (node_id: string, concept_name: string, reason: "due" | "ready") => ({
      node_id, concept_name, course_id: "c1", reason, p_known: 0.5, band: "develop" as const,
      due_at: reason === "due" ? "2026-11-07T12:00:00Z" : null, open_misconceptions: 0,
    });
    // Due: Arrays (unexplored in the graph fixture); ready: Loops — Focus
    // should prefer Arrays as Up Next, and the rail should say "Due Reviews".
    vi.mocked(getStudyNext).mockResolvedValue({
      due: [planned("arr", "Arrays", "due")],
      misconceptions: [],
      ready: [planned("loop", "Loops", "ready")],
    });
    renderHub();
    await hubLoaded();
    await waitFor(() => expect(getStudyNext).toHaveBeenCalledWith("u1", "c1"));
    await waitFor(() => expect(screen.getByRole("button", { name: /1 review due/ })).toBeTruthy());
    const focus = screen.getByTestId("focus-card");
    expect(within(focus).getByText("Arrays")).toBeTruthy();
    expect(within(focus).getByText("Up Next")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /1 review due/ }));
    const dueDlg = screen.getByRole("region", { name: "Due reviews" });
    expect(within(dueDlg).getByText("Due for review")).toBeTruthy();
    // W8.3b / W3.3b: Due Reviews offer Practice what's due beside Flashcards.
    expect(within(dueDlg).getByTestId("due-reviews-flashcards").textContent).toBe("Review");
    expect(within(dueDlg).getByTestId("due-reviews-quiz").textContent).toBe("Practice what's due");
    fireEvent.click(within(dueDlg).getByTestId("due-reviews-quiz"));
    expect(push).toHaveBeenLastCalledWith(
      "/quiz?course=c1&from=link&return=%2Fstudy%3Fcourse%3Dc1&reviews=1",
    );
  });

  it("Due Reviews keep Flashcards-only while hide_quiz is on", async () => {
    flagState.hideQuiz = true;
    vi.mocked(getStudyNext).mockResolvedValue({
      due: [{
        node_id: "arr", concept_name: "Arrays", course_id: "c1", reason: "due",
        p_known: 0.5, band: "develop", due_at: "2026-11-07T12:00:00Z", open_misconceptions: 0,
      }],
      misconceptions: [],
      ready: [],
    });
    renderHub();
    await hubLoaded();
    await waitFor(() => expect(screen.getByRole("button", { name: /1 review due/ })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /1 review due/ }));
    const dueDlg = screen.getByRole("region", { name: "Due reviews" });
    expect(within(dueDlg).getByRole("link", { name: "Review" })).toBeTruthy();
    expect(within(dueDlg).queryByTestId("due-reviews-quiz")).toBeNull();
  });

  it("without learner-next, Quick Reviews stay Flashcards-only (no Quiz secondary)", async () => {
    renderHub();
    await hubLoaded();
    const row = screen.getByRole("button", { name: /quick reviews?/ });
    fireEvent.click(row);
    const list = screen.getByRole("region", { name: "Quick reviews" });
    expect(within(list).getByRole("link", { name: "Review" })).toBeTruthy();
    expect(within(list).queryByTestId("due-reviews-quiz")).toBeNull();
  });

  it("a tile's ... tooltip names what its menu offers", async () => {
    renderHub();
    await hubLoaded();
    expect(screen.getByTestId("tile-actions-loop").getAttribute("title")).toBe("Quiz or flashcards for this concept");
    cleanup();

    flagState.hideQuiz = true;
    try {
      renderHub();
      await hubLoaded();
      expect(screen.getByTestId("tile-actions-loop").getAttribute("title")).toBe("Flashcards for this concept");
    } finally {
      flagState.hideQuiz = false;
    }
  });

  it("a first read of the dates that lands after a save does not undo what the save showed", async () => {
    const before = await vi.mocked(api.getAllAssignments).getMockImplementation()!("u1");
    let landFirstRead!: () => void;
    vi.mocked(api.getAllAssignments).mockImplementationOnce(() => new Promise(res => { landFirstRead = () => res(before); }));
    // The read the save triggers answers with the new exam in it.
    vi.mocked(api.getAllAssignments).mockResolvedValue({
      assignments: [...before.assignments, { id: "fin", user_id: "u1", title: "Final", due_date: iso(15), assignment_type: "exam", course_id: "c1" }],
    });
    renderHub();
    // No exams yet (the first read is still out): add one from the empty row.
    fireEvent.click(await screen.findByText("+ Add Exam or Deadline"));
    const dlg = screen.getByRole("dialog", { name: "Exams and deadlines" });
    fireEvent.change(within(dlg).getByLabelText("Name"), { target: { value: "Final" } });
    fireEvent.click(within(dlg).getByText("Save Dates"));
    expect(await screen.findByRole("tab", { name: /Final/ })).toBeTruthy();
    await act(async () => { landFirstRead(); });
    expect(screen.getByRole("tab", { name: /Final/ })).toBeTruthy();
  });

  it("a goal saved while the daily read is down still shows as the goal", async () => {
    vi.mocked(getStudyDaily).mockRejectedValue(new Error("down"));
    renderHub();
    await hubLoaded();
    // The server's default until a read answers.
    fireEvent.click(screen.getByRole("button", { name: /Daily goal: 30 minutes/ }));
    fireEvent.click(screen.getByRole("radio", { name: "60 minutes" }));
    expect(await screen.findByRole("button", { name: /Daily goal: 60 minutes/ })).toBeTruthy();
    expect(setStudyDailyGoal).toHaveBeenCalledWith("u1", 60);
  });

  it("a flashcard with an unreadable review date does not take the hub down", async () => {
    vi.mocked(api.getFlashcards).mockResolvedValue({ flashcards: [
      { id: "bad", topic: "Loops", last_reviewed_at: "not a date" },
      { id: "ok", topic: "Recursion", last_reviewed_at: new Date(2026, 10, 8, 9).toISOString() },
    ] });
    renderHub();
    await hubLoaded();
    const rail = screen.getByRole("region", { name: "Recent activity" });
    await waitFor(() => expect(within(rail).getByText("1 card")).toBeTruthy());
    expect(within(rail).queryByText("Loops")).toBeNull();
  });

  it("a course with no concepts shows no readiness figure, not 0%", async () => {
    vi.mocked(api.getGraph).mockResolvedValue({ nodes: [], edges: [], stats: {} });
    renderHub();
    await hubLoaded();
    expect(screen.getByTestId("readiness-pct").textContent).toBe("–");
    expect(screen.queryByText("0%")).toBeNull();
    // No number to qualify, so no note about the exam either.
    expect(screen.queryByTestId("readiness-unlinked-note")).toBeNull();
    // Nothing to draw or filter either; the block beside it says why.
    const band = screen.getByLabelText("Readiness");
    expect(within(band).queryByRole("img")).toBeNull();
    expect(within(band).queryByRole("button", { name: /Mastered/ })).toBeNull();
    expect(within(band).getByText("No concepts yet")).toBeTruthy();
  });

  it("this week's trend is the server's week_delta, not the sum of the five events it sends", async () => {
    // Loops moved +0.05 six times this week; the payload carries five of them.
    const lastFive = Array.from({ length: 5 }, () => ({ delta: 0.05, created_at: new Date(2026, 10, 6).toISOString() }));
    vi.mocked(api.getGraph).mockResolvedValue({
      nodes: [
        { ...node("var", "Variables", "mastered", 0.96), week_delta: 0 },
        { ...node("loop", "Loops", "learning", 0.6), mastery_events: lastFive, week_delta: 0.3 },
      ],
      edges: [], stats: {},
    });
    renderHub();
    await hubLoaded();
    // 0.3 over two concepts = +15 points; the five events alone would say +13.
    expect(screen.getByText("+15% this week")).toBeTruthy();
  });

  it("cards made for another course's same-named concept are not counted or listed here", async () => {
    vi.mocked(api.getFlashcards).mockResolvedValue({ flashcards: [
      { id: "theirs", topic: "Loops", course_id: "c2", last_reviewed_at: new Date(2026, 10, 8, 9).toISOString() },
      { id: "ours", topic: "Recursion", course_id: "c1", last_reviewed_at: new Date(2026, 10, 8, 9).toISOString() },
    ] });
    renderHub();
    await hubLoaded();
    fireEvent.click(screen.getByTestId("tile-actions-loop"));
    expect(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Make Flashcards" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("tile-actions-rec"));
    expect(within(screen.getByRole("menu")).getByRole("menuitem", { name: "1 Flashcards" })).toBeTruthy();
    const rail = screen.getByRole("region", { name: "Recent activity" });
    expect(within(rail).getAllByText("1 card")).toHaveLength(1); // Recursion's review only
    expect(within(rail).queryByText("Loops")).toBeNull();
  });

  it("the hub still works when the dates cannot be read", async () => {
    vi.mocked(api.getAllAssignments).mockRejectedValue(new Error("calendar is down"));
    renderHub();
    // No exam to speak for: the course's own mastery, and every other panel.
    expect(await screen.findByText("CS101 Mastery")).toBeTruthy();
    expect(screen.getByTestId("readiness-pct").textContent).toBe("47%");
    // All concepts is the one tab; the link to add an exam follows it.
    expect(screen.getAllByRole("tab").map(t => t.textContent)).toEqual(["All concepts4 concepts"]);
    expect(screen.getByRole("tablist").contains(screen.getByText("+ Add Exam or Deadline"))).toBe(false);
    for (const id of ["var", "loop", "rec", "arr"]) expect(screen.getByTestId(`tile-${id}`)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Upcoming deadlines, 0 this week"));
    expect(within(screen.getByRole("dialog", { name: "Upcoming deadlines" })).getByText("Nothing due for this course.")).toBeTruthy();
  });
});

describe("StudyHub saves exams and deadlines", () => {
  const FINAL = { id: "fin", user_id: "u1", title: "Final", due_date: iso(15), assignment_type: "exam", course_id: "c1" };
  /** Adds a row named `name` in the dates editor and saves it. */
  const addExam = (name: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Add exam or deadline" }));
    const dlg = screen.getByRole("dialog", { name: "Exams and deadlines" });
    if (name) fireEvent.change(within(dlg).getAllByLabelText("Name").at(-1)!, { target: { value: name } });
    fireEvent.click(within(dlg).getByText("Save Dates"));
  };
  /** The dates the next reads answer with: the fixture's, plus `extra`. */
  const nextReadsAdd = async (...extra: unknown[]) => {
    const before = await vi.mocked(api.getAllAssignments).getMockImplementation()!("u1");
    vi.mocked(api.getAllAssignments).mockResolvedValueOnce(before);
    vi.mocked(api.getAllAssignments).mockResolvedValue({ assignments: [...before.assignments, ...extra] } as never);
  };

  it("says what the calendar skipped instead of 'Dates saved'", async () => {
    vi.mocked(api.saveAssignments).mockResolvedValueOnce({
      saved_count: 0, skipped_count: 1, skipped: [{ title: "Exam 2", due_date: iso(15), reason: "duplicate" }],
    } as never);
    renderHub();
    await hubLoaded();
    addExam("Exam 2");
    expect(await screen.findByText('Not saved: "Exam 2" (already on your calendar).')).toBeTruthy();
    expect(screen.queryByText("Dates saved")).toBeNull();
  });

  it("does not claim a save when fewer rows went in than were sent, even with no list of them", async () => {
    vi.mocked(api.saveAssignments).mockResolvedValueOnce({ saved_count: 0 });
    renderHub();
    await hubLoaded();
    addExam("Final");
    expect(await screen.findByText("1 of 1 new date was not saved.")).toBeTruthy();
    expect(screen.queryByText("Dates saved")).toBeNull();
  });

  it("says 'Dates saved' when every row went in", async () => {
    renderHub();
    await hubLoaded();
    addExam("Final");
    expect(await screen.findByText("Dates saved")).toBeTruthy();
  });

  it("a blank row's default name does not repeat one already there", async () => {
    // "Exam 4" is where a fourth row's default would land.
    vi.mocked(api.getAllAssignments).mockResolvedValue({ assignments: [
      { id: "hw", user_id: "u1", title: "Lab 5", due_date: iso(10), assignment_type: "homework", course_id: "c1" },
      { id: "e2", user_id: "u1", title: "Exam 2", due_date: iso(18), assignment_type: "exam", course_id: "c1" },
      { id: "e4", user_id: "u1", title: "Exam 4", due_date: iso(20), assignment_type: "exam", course_id: "c1" },
    ] });
    renderHub();
    await hubLoaded();
    addExam("");
    await waitFor(() => expect(api.saveAssignments).toHaveBeenCalledWith(
      "u1", [{ title: "Exam 5", course_id: "c1", due_date: iso(15), assignment_type: "exam" }],
    ));
  });

  it("re-reads the course's outline after a save, and shows what it now says", async () => {
    await nextReadsAdd(FINAL);
    // Before the save the outline links nothing; after it, Loops is on the Final.
    vi.mocked(getTopicChecklist).mockResolvedValueOnce(withLinks({ topics: [], needs_refresh: false }) as never);
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: [topic("t-loop", "Loops", null, "loop", ["fin"])], needs_refresh: false }) as never);
    renderHub();
    await hubLoaded();
    expect(getTopicChecklist).toHaveBeenCalledTimes(1);
    addExam("Final");
    // The new exam's tab is selected, and its readiness is over its own concept.
    expect(await screen.findByText("Ready for Final")).toBeTruthy();
    // The label is the exam's from the first paint, so it is the caveat going
    // away that marks the re-read landing — not the label changing.
    await waitFor(() => expect(unlinkedNote()).toBeNull());
    expect(screen.getByTestId("readiness-pct").textContent).toBe("60%");
    expect(vi.mocked(getTopicChecklist).mock.calls.map(c => c[1])).toEqual(["c1", "c1"]);
  });

  it("the roadmap keeps its columns while the outline is re-read", async () => {
    await nextReadsAdd(FINAL);
    let land!: () => void;
    vi.mocked(getTopicChecklist).mockResolvedValueOnce(withLinks({ topics: CATEGORISED, needs_refresh: false }) as never);
    vi.mocked(getTopicChecklist).mockReturnValue(new Promise(res => { land = () => res(withLinks({ topics: CATEGORISED, needs_refresh: false })); }) as never);
    renderHub();
    await hubLoaded();
    await waitFor(() => expect(roadmapText("Programming Fundamentals")).toBeTruthy());
    addExam("Final");
    await screen.findByRole("tab", { name: /Final/ });
    await waitFor(() => expect(getTopicChecklist).toHaveBeenCalledTimes(2));
    // Still in flight: no flash back to the fallback layers.
    expect(roadmapText("Programming Fundamentals")).toBeTruthy();
    expect(roadmapText("Foundations")).toBeNull();
    await act(async () => { land(); });
    expect(roadmapText("Programming Fundamentals")).toBeTruthy();
  });

  it("a save lets the outline be generated again for the course's new exams", async () => {
    await nextReadsAdd(FINAL);
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: [], needs_refresh: true }) as never);
    vi.mocked(refreshTopicChecklist).mockResolvedValueOnce(withLinks({ topics: CATEGORISED, needs_refresh: false }) as never);
    vi.mocked(refreshTopicChecklist).mockResolvedValue(withLinks({ topics: [topic("t-loop", "Loops", null, "loop", ["fin"])], needs_refresh: false }) as never);
    renderHub();
    await hubLoaded();
    await waitFor(() => expect(roadmapText("Programming Fundamentals")).toBeTruthy());
    expect(refreshTopicChecklist).toHaveBeenCalledTimes(1);
    addExam("Final");
    expect(await screen.findByText("Ready for Final")).toBeTruthy();
    // The save shows first; the re-read and the second refresh follow it.
    await waitFor(() => expect(refreshTopicChecklist).toHaveBeenCalledTimes(2));
  });

  it("saving with nothing changed re-reads nothing", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(screen.getByLabelText(/^Upcoming deadlines, /));
    fireEvent.click(screen.getByText("Manage Dates"));
    fireEvent.click(within(screen.getByRole("dialog", { name: "Exams and deadlines" })).getByText("Save Dates"));
    expect(await screen.findByText("Dates saved")).toBeTruthy();
    expect(getTopicChecklist).toHaveBeenCalledTimes(1);
    expect(api.saveAssignments).not.toHaveBeenCalled();
  });
});

describe("StudyHub never shows an older outline over a newer one", () => {
  const OLD = [
    topic("old", "Old Unit", null, null),
    topic("t-var", "Variables", "old", "var"),
    topic("t-loop", "Loops", "old", "loop"),
    topic("t-rec", "Recursion", "old", "rec"),
    topic("t-arr", "Arrays", "old", "arr"),
  ];

  it("a generation that already finished is not laid over a later read", async () => {
    // First visit: nothing saved, so the hub generates; that lands as OLD.
    vi.mocked(getTopicChecklist).mockResolvedValueOnce(withLinks({ topics: [], needs_refresh: true }) as never);
    vi.mocked(refreshTopicChecklist).mockResolvedValue(withLinks({ topics: OLD, needs_refresh: false }) as never);
    renderHub({ courses: [COURSE, COURSE2] });
    await hubLoaded();
    await waitFor(() => expect(roadmapText("Old Unit")).toBeTruthy());
    // Away and back: the read is newer than that generation, and still says
    // the outline could be refreshed. What it returned is what shows.
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: CATEGORISED, needs_refresh: true }) as never);
    pickCourse("MA225");
    pickCourse("CS101");
    await waitFor(() => expect(roadmapText("Programming Fundamentals")).toBeTruthy());
    await act(async () => {}); // let the memoised generation's reply run, if it were going to
    expect(roadmapText("Old Unit")).toBeNull();
    expect(roadmapText("Programming Fundamentals")).toBeTruthy();
    expect(refreshTopicChecklist).toHaveBeenCalledTimes(1); // and it is not asked for again
  });
});
