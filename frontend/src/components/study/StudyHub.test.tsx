// @vitest-environment jsdom
/**
 * Study hub (Sapling Study v2): every panel renders from the real clients, and
 * each control does what the design says (tabs, tool buttons -> tool pages, manage
 * dates -> calendar writes, legend filter, tile menu).
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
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
  getSessions: vi.fn(async () => ({ sessions: [] })),
}));
vi.mock("@/lib/studyGuide/api", () => ({ listGuides: vi.fn() }));
// The Clov module's plan read (./setup/clovActivity.ts): none.
vi.mock("@/lib/plans/api", () => ({ listPlans: vi.fn(async () => []) }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: vi.fn() }));
vi.mock("@/lib/quizV2/api", () => ({ fetchQuizV2History: vi.fn(), fetchQuizV2Resume: vi.fn(async () => ({ session: null })) , fetchQuizV2Config: vi.fn(() => new Promise(() => {})), fetchQuizV2Setup: vi.fn(() => new Promise(() => {})) }));
vi.mock("@/lib/studyApi", () => ({
  getStudyDaily: vi.fn(),
  setStudyDailyGoal: vi.fn(async (_u: string, m: number) => ({ goal_minutes: m })),
  getStudyNext: vi.fn(),
  getStudyReadiness: vi.fn(async () => { throw new Error("no forecast"); }),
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
import { getStudyDaily, getStudyNext, getStudyReadiness, setStudyDailyGoal } from "@/lib/studyApi";
import { fetchQuizV2Resume } from "@/lib/quizV2/api";
import { listGuides } from "@/lib/studyGuide/api";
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
/** The tools section's name (its heading). */
const TOOLS = "Or study your own way";
/** The sidebar's list of what the page can be about. */
const SCOPES = { name: "What you are studying for" } as const;
/** A sidebar row that scopes the page (a button; homework rows are not). */
const scope = (name: RegExp) => within(screen.getByRole("navigation", SCOPES)).getByRole("button", { name });
const findScope = async (name: RegExp) => within(await screen.findByRole("navigation", SCOPES)).findByRole("button", { name });
/** The selected sidebar row. */
const selectedScope = () => within(screen.getByRole("navigation", SCOPES)).getAllByRole("button").filter(b => b.getAttribute("aria-current") === "true");
/** The green hero: readiness and Up Next. */
const hero = () => screen.getByRole("region", { name: "Readiness and what is next" });
/** The concept list (the old roadmap). */
const conceptList = () => screen.getByTestId("concept-list");
/** The hero's legend, as shown: only the states the concepts are in. */
const legendShown = () => within(hero()).queryAllByTitle("Highlight these in the concept list").map(b => b.textContent);
/** The hub is in with its exams: their rows are up, All concepts selected. */
const hubLoaded = async () => {
  await findScope(/Exam 2/);
  return screen.findByText(COURSE_READINESS);
};
/** What a student does to study for Exam 2: pick its row (All concepts is the default). */
const pickExam2 = async () => {
  fireEvent.click(await findScope(/Exam 2/));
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
  it("renders the sidebar, the hero and the concept list from real data", async () => {
    renderHub();
    // Variables is the one of the four that is ready (proficient).
    await waitFor(() => expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 4 concepts ready"));
    // The default is All concepts: the course's own, no date, no caveat.
    expect(screen.getByText(COURSE_READINESS)).toBeTruthy();
    expect(screen.queryByTestId("readiness-meta")).toBeNull();
    expect(unlinkedNote()).toBeNull();
    // The bar is one picture, named by its states.
    expect(within(hero()).getByRole("img", { name: "1 mastered, 1 learning, 1 struggling, 1 not started" })).toBeTruthy();
    // The sidebar: All concepts, then the exams and quizzes, then the homework still ahead.
    const nav = screen.getByRole("navigation", SCOPES);
    const rows = within(nav).getAllByRole("button").filter(b => b.dataset.testid?.startsWith("study-scope-"));
    expect(rows.map(b => b.textContent)).toEqual(["All concepts4 concepts1 of 4", "Exam 2Wed, Nov 18", "Quiz 3Fri, Nov 20"]);
    expect(within(nav).getByRole("list", { name: "Exams" }).textContent).toBe("Exam 2Wed, Nov 18Quiz 3Fri, Nov 20");
    // Homework is listed with its date (and how soon), as text: it does not scope the page.
    const homework = within(nav).getByRole("list", { name: "Homework due" });
    expect(within(homework).getByTestId("study-dated-hw").textContent).toBe("Lab 5 · Tue, Nov 10 · in 2 days");
    expect(within(homework).queryByRole("button")).toBeNull();
    // Edit dates sits next to Add, under the lists.
    expect(screen.getByTestId("study-edit-dates").textContent).toBe("Edit dates");
    expect(screen.getByTestId("study-side-add").parentElement).toBe(screen.getByTestId("study-edit-dates").parentElement);
    expect(selectedScope().map(b => b.textContent)).toEqual(["All concepts4 concepts1 of 4"]);
    // Nothing links concepts to Exam 2, so on its row the figure is still the
    // course's, but the hero is named for the exam, and the note says why.
    await pickExam2();
    expect(selectedScope().map(b => b.textContent)).toEqual(["Exam 2Wed, Nov 18"]);
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 4 concepts ready");
    expect(unlinkedNote()!.textContent).toBe("No topics are linked to Exam 2 yet.");
    expect(screen.getByTestId("readiness-meta").textContent).toBe("Wed, Nov 18");
    // Do this next is the struggling concept.
    const card = screen.getByTestId("focus-card");
    expect(within(hero()).getByTestId("focus-card")).toBe(card);
    expect(within(card).getByText("Do this next")).toBeTruthy();
    expect(within(card).getByRole("heading", { name: "Clear up Recursion" })).toBeTruthy();
    // One Start (a quiz on it), then Clov and its flashcards as text links.
    expect(within(card).getByRole("link", { name: "Start a quiz on Recursion" }).getAttribute("href")).toContain("concept=rec");
    expect(within(card).getByTestId("focus-learn").getAttribute("href")).toContain("concept=rec");
    expect(within(card).getByTestId("focus-learn").textContent).toBe("learn it with Clov");
    expect(within(card).getByTestId("focus-cards").textContent).toBe("make flashcards");
    // Its prerequisite and the gap reason sit in the bar at the foot of the concepts.
    const bar = screen.getByTestId("selected-concept");
    expect(within(bar).getByText("Recursion")).toBeTruthy();
    expect(within(bar).getByTestId("focus-gap-warning").textContent).toMatch(/Based on Loops, which isn't proficient yet/);
    expect(within(bar).getByRole("link", { name: "Open in graph" }).getAttribute("href")).toBe("/dashboard?node=rec");
    // Legend counts: only the states the concepts are in.
    expect(legendShown()).toEqual(["1 mastered", "1 learning", "1 struggling", "1 not started"]);
    // The compact daily goal (minutes); Recent Activity has left the page.
    expect(screen.getByTestId("daily-goal-compact").textContent).toBe("Today25 of 40 minDaily goal");
    expect(screen.queryByRole("region", { name: "Recent activity" })).toBeNull();
  });

  it("hides the sidebar like the Tutor's, and Study stays the page's one h1", async () => {
    try {
      renderHub();
      await hubLoaded();
      expect(screen.getAllByRole("heading", { level: 1 }).map(h => h.textContent)).toEqual(["Study"]);
      expect(screen.getByRole("navigation", { name: "Study" })).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Hide study sidebar" }));
      await waitFor(() => expect(screen.queryByTestId("study-sidebar")).toBeNull());
      const show = screen.getByTestId("study-sidebar-show");
      expect(document.activeElement).toBe(show);
      // The hub has no title of its own: "Study" is still its h1, for a screen reader.
      const h1s = screen.getAllByRole("heading", { level: 1 });
      expect(h1s.map(h => [h.textContent, h.className])).toEqual([["Study", "sr-only"]]);
      // The page is still there, and the reopen brings the sidebar back.
      expect(screen.getByText(COURSE_READINESS)).toBeTruthy();
      fireEvent.click(show);
      expect(await screen.findByTestId("study-sidebar")).toBeTruthy();
      expect(screen.queryByTestId("study-sidebar-show")).toBeNull();
    } finally {
      window.sessionStorage.clear();
    }
  });

  it("keeps the reviews for a student with no course this term", async () => {
    renderHub({ courses: [], railReviews: <div data-testid="reviews-slot">due</div> });
    expect(await screen.findByTestId("reviews-slot")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Study" })).toBeTruthy();
  });

  it("offers the four tools as one radio group, Quiz unless hide_quiz hides it (#620), Clov unless hide_tutor does", async () => {
    renderHub();
    await hubLoaded();
    const tools = screen.getByRole("region", { name: TOOLS });
    const radios = () => within(screen.getByRole("radiogroup", { name: TOOLS })).getAllByRole("radio");
    expect(radios().map(r => r.dataset.testid)).toEqual(["study-tool-quiz", "study-tool-cards", "study-tool-guide", "study-tool-clov"]);
    // The Study tour points at it (components/tour/tours.ts).
    expect(screen.getByTestId("study-tools")).toBe(tools);
    expect(screen.queryByTestId("study-empty")).toBeNull();
    cleanup();

    flagState.hideQuiz = true;
    flagState.flags = { hide_tutor: "on" };
    try {
      renderHub();
      await hubLoaded();
      expect(radios().map(r => r.dataset.testid)).toEqual(["study-tool-cards", "study-tool-guide"]);
      expect(within(screen.getByRole("region", { name: TOOLS })).queryByRole("link", { name: "All quizzes" })).toBeNull();
      // Nor anywhere else: Do this next starts flashcards, and no Clov link.
      const card = screen.getByTestId("focus-card");
      expect(within(card).queryByTestId("focus-quiz")).toBeNull();
      expect(within(card).queryByTestId("focus-learn")).toBeNull();
      expect(within(card).getByTestId("focus-cards").textContent).toBe("Start");
    } finally {
      flagState.hideQuiz = false;
      flagState.flags = {};
    }
  });

  it("names the roadmap columns from the course's checklist, not the fallback labels", async () => {
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: CATEGORISED }) as never);
    renderHub();
    const roadmap = await screen.findByTestId("concept-list");
    await waitFor(() => expect(within(roadmap).getByText("Programming Fundamentals")).toBeTruthy());
    expect(within(roadmap).getByText("Control Flow")).toBeTruthy();
    expect(within(roadmap).queryByText("Foundations")).toBeNull();
    expect(within(roadmap).queryByText("Core Methods")).toBeNull();
  });

  it("a course over the concept cap lists 20 concepts, says so, and shows all on a tap", async () => {
    vi.mocked(api.getGraph).mockResolvedValue({
      nodes: Array.from({ length: 30 }, (_, i) => node(`k${i}`, `Concept ${i}`, "learning", 0.5)), edges: [], stats: {},
    });
    renderHub();
    const list = await screen.findByTestId("concept-list");
    const note = await within(list).findByTestId("concept-list-cap");
    expect(note.textContent).toMatch(/Showing 20 of 30 concepts/);
    // The label still counts the whole course, the hidden ten too.
    expect(within(list).getByTestId("concept-list-label").textContent).toBe("0 of 30 mastered");
    // One group: four rows, and the other 16 of the 20 folded.
    expect(within(list).getAllByTestId(/^tile-k/)).toHaveLength(4);
    expect(list.textContent).toMatch(/16 more/);
    fireEvent.click(within(list).getByTestId("concept-list-cap-toggle"));
    await waitFor(() => expect(list.textContent).toMatch(/26 more/));
    expect(within(list).getByTestId("concept-list-cap").textContent).toMatch(/Showing all 30 concepts.*Show fewer/);
  });

  it("says nothing about a cap for a course under it", async () => {
    renderHub();
    const list = await screen.findByTestId("concept-list");
    await waitFor(() => expect(within(list).getByText("Foundations")).toBeTruthy());
    expect(within(list).queryByTestId("concept-list-cap")).toBeNull();
  });

  it("keeps the fallback labels when the course has no checklist", async () => {
    renderHub(); // beforeEach mocks an empty outline
    const roadmap = await screen.findByTestId("concept-list");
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

  /** A link in the Study tools section ("All quizzes"). */
  const tool = (name: string) => within(screen.getByRole("region", { name: TOOLS })).getByRole("link", { name });

  it("the tools' All guides opens the Study Guides home, whatever exam is selected", async () => {
    renderHub();
    await hubLoaded();
    expect(tool("All guides").getAttribute("href")).toBe("/study/guide");
    fireEvent.click(tool("All guides"));
    expect(push).toHaveBeenLastCalledWith("/study/guide");
    push.mockClear();
    fireEvent.click(scope(/Quiz 3/));
    fireEvent.click(tool("All guides"));
    expect(push).toHaveBeenLastCalledWith("/study/guide");
  });

  it("the tools' All quizzes opens the quiz page on this course without starting one", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(tool("All quizzes"));
    expect(screen.queryByRole("dialog")).toBeNull();
    // No start=1: the quiz home offers this course; the student starts it.
    expect(push).toHaveBeenLastCalledWith("/quiz?course=c1&from=link&return=%2Fstudy%3Fcourse%3Dc1");
  });

  it("the tools' All sets opens its page on this course", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(tool("All sets"));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(push).toHaveBeenLastCalledWith("/flashcards?course=c1");
  });

  it("legend chips filter the roadmap and a tile's ... opens its action menu", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(screen.getByRole("button", { name: /1\s*Mastered/i }));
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
    expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Loops$/ })).toBeTruthy();
    // ... and so does a press anywhere else on the tile, once: the second unselects.
    fireEvent.click(tile);
    expect(select.getAttribute("aria-pressed")).toBe("false");
    // The bar under the figure is a picture, not a control (selecting is the list's).
    expect(within(hero()).queryByRole("group", { name: "Concepts" })).toBeNull();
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

  it("hovering a tile never swaps the focus card (no layout jump); the gap shows on the tile and in the bar", async () => {
    renderHub();
    await hubLoaded();
    const card = screen.getByTestId("focus-card");
    expect(within(card).getByRole("heading", { name: /Recursion$/ })).toBeTruthy();
    // The prerequisite gap is the mark on the concept's own tile, named for a
    // screen reader (not a tooltip alone), and the reason in the bar at the
    // foot of the concept column.
    expect(within(screen.getByTestId("tile-rec")).getByRole("img", { name: /isn't proficient yet/ })).toBeTruthy();
    expect(within(screen.getByTestId("focus-gap-warning")).getByText(/isn't proficient yet/)).toBeTruthy();
    // Hovering another tile used to re-render the card for it, reflowing the
    // roadmap under the pointer.
    fireEvent.mouseEnter(screen.getByTestId("tile-var"));
    expect(within(card).getByRole("heading", { name: /Recursion$/ })).toBeTruthy();
    fireEvent.mouseLeave(screen.getByTestId("tile-var"));
    // A click is what moves the focus.
    fireEvent.click(screen.getByTestId("tile-var"));
    expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Variables$/ })).toBeTruthy();
  });

  it("Add an exam or quiz opens the editor on a new row, ready to type", async () => {
    renderHub();
    await hubLoaded();
    fireEvent.click(screen.getByRole("button", { name: "Add an exam or quiz" }));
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
    // The dates editor, for changing what is there: the sidebar's Edit dates.
    fireEvent.click(screen.getByRole("button", { name: "Edit dates" }));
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
    fireEvent.click(await screen.findByRole("button", { name: "Add an exam or quiz" }));
    const dlg = screen.getByRole("dialog", { name: "Exams and deadlines" });
    expect(within(dlg).getAllByLabelText("Name")).toHaveLength(1); // the new row only
    release();
    await hubLoaded(); // the list arrives under the open modal
    fireEvent.change(within(dlg).getAllByLabelText("Name").at(-1)!, { target: { value: "Final" } });
    fireEvent.click(within(dlg).getByText("Save Dates"));
    await waitFor(() => expect(api.saveAssignments).toHaveBeenCalled());
    expect(api.deleteAssignment).not.toHaveBeenCalled();
    expect(api.updateAssignment).not.toHaveBeenCalled();
  });

  /** The sidebar's compact goal opens the full card in a dialog. */
  const openGoal = async () => {
    fireEvent.click(await screen.findByTestId("daily-goal-compact"));
    return screen.getByRole("dialog", { name: "Daily goal" });
  };

  it("the sidebar's daily goal opens the card, with the week and today's split", async () => {
    renderHub();
    const dlg = await openGoal();
    const goalCard = within(dlg).getByTestId("daily-goal");
    expect(within(goalCard).getByRole("button", { name: /Daily goal: 40 minutes/ })).toBeTruthy();
    expect(within(goalCard).queryByLabelText("Edit daily goal")).toBeNull(); // the gear is gone
    fireEvent.click(within(dlg).getByRole("button", { name: "Close dialog" }));
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Daily goal" })).toBeNull());
  });

  it("the daily goal is changed with one tap on a preset", async () => {
    renderHub();
    await openGoal();
    // The target itself is the edit button; it opens the presets in its place.
    fireEvent.click(await screen.findByRole("button", { name: /Daily goal: 40 minutes/ }));
    const presets = screen.getByRole("radiogroup", { name: /Daily goal/ });
    expect(within(presets).getAllByRole("radio").map(r => r.textContent)).toEqual(["15", "30", "45", "60", "90"]);
    fireEvent.click(within(presets).getByRole("radio", { name: "60 minutes" }));
    await screen.findByRole("button", { name: /Daily goal: 60 minutes/ });
    expect(setStudyDailyGoal).toHaveBeenCalledWith("u1", 60);
    expect(screen.queryByRole("radiogroup", { name: /Daily goal/ })).toBeNull();
    // The sidebar's own line follows the saved goal.
    expect(screen.getByTestId("daily-goal-compact").textContent).toBe("Today25 of 60 minDaily goal");
  });

  it("any other number goes through the custom field", async () => {
    renderHub();
    await openGoal();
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
    await openGoal();
    fireEvent.click(await screen.findByRole("button", { name: /Daily goal: 40 minutes/ }));
    // (The tools are a radio group too, outside the dialog.)
    const goalPresets = { name: /Daily goal/ };
    fireEvent.keyDown(screen.getByRole("radiogroup", goalPresets), { key: "Escape" });
    expect(screen.queryByRole("radiogroup", goalPresets)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Daily goal: 40 minutes/ }));
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole("radiogroup", goalPresets)).toBeNull();
    expect(screen.getByRole("button", { name: /Daily goal: 40 minutes/ })).toBeTruthy();
    expect(setStudyDailyGoal).not.toHaveBeenCalled();
  });
});

/** Pick a course in the header's dropdown. */
const pickCourse = (code: string) => {
  fireEvent.click(screen.getAllByRole("button").find(b => b.getAttribute("aria-haspopup") === "listbox")!);
  fireEvent.click(screen.getByRole("option", { name: new RegExp(code) }));
};
const roadmapText = (text: string | RegExp) => within(conceptList()).queryByText(text);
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
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 4 concepts ready");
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
  /** The hero's bar: a segment per concept. */
  const squares = () => [...hero().querySelectorAll("[data-level]")];
  /** The legend: only the states the concepts are in, and so their count. */
  const legend = legendShown;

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

  it("opens on the exam a Study list page's sidebar picked (/study?exam=)", async () => {
    renderHub({ initialExamId: "e2" });
    expect(await screen.findByText(EXAM_READINESS)).toBeTruthy();
    expect((await findScope(/Exam 2/)).getAttribute("aria-current")).toBe("true");
  });

  it("an exam the course does not have selects nothing (All concepts)", async () => {
    renderHub({ initialExamId: "not-an-exam" });
    await hubLoaded();
    expect((await findScope(/All concepts/)).getAttribute("aria-current")).toBe("true");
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
    expect(screen.getByTestId("readiness-pct").textContent).toBe("0 of 2 concepts ready");
    // Two left, ten days out: the pace (never a countdown), and no forecast
    // while the exam-day read has nothing to say.
    expect(screen.getByTestId("readiness-pace").textContent).toBe("One concept every five days gets you to all 2.");
    expect(squares()).toHaveLength(2);
    expect(legend()).toEqual(["1 learning", "1 struggling"]);

    // The roadmap is the exam's two concepts, Up Next is one of them
    // (Recursion), and the legend still filters the roadmap.
    for (const id of ["loop", "rec"]) expect(screen.getByTestId(`tile-${id}`)).toBeTruthy();
    for (const id of ["var", "arr"]) expect(screen.queryByTestId(`tile-${id}`)).toBeNull();
    expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Recursion$/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^1\s*Learning$/i }));
    expect(screen.getByTestId("tile-loop").dataset.dim).toBeUndefined();
    expect(screen.getByTestId("tile-rec").dataset.dim).toBe("true");

    // Quiz 3 has nothing linked: the course's number, under QUIZ 3's name.
    expect(unlinkedNote()).toBeNull();
    fireEvent.click(scope(/Quiz 3/));
    expect(screen.getByText("Ready for Quiz 3")).toBeTruthy();
    expect(unlinkedNote()!.textContent).toBe("No topics are linked to Quiz 3 yet.");
    expect(screen.queryByText("Ready for Exam 2")).toBeNull();
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 4 concepts ready");
    // Nothing linked: no pace for a figure that is not the quiz's own.
    expect(screen.queryByTestId("readiness-pace")).toBeNull();
    expect(squares()).toHaveLength(4);
    expect(legend()).toEqual(["1 mastered", "1 learning", "1 struggling", "1 not started"]);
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
    expect(selectedScope().map(b => b.textContent)).toEqual(["Exam 2Wed, Nov 18"]);
    await waitFor(() => expect(unlinkedNote()!.textContent).toBe("No topics are linked to Exam 2 yet."));
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 4 concepts ready"); // mean of 96, 60, 30, 0
    expect(squares()).toHaveLength(4);
    expect(legend()).toEqual(["1 mastered", "1 learning", "1 struggling", "1 not started"]);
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
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 4 concepts ready");
    await pickExam2();
    // Not the whole course's 47% under the exam's name, nor a note that
    // nothing is linked to it: the outline that would say is still being read.
    expect(screen.getByTestId("readiness-pct").textContent).toBe("–");
    expect(unlinkedNote()).toBeNull();
    expect(screen.queryByTestId("focus-card")).toBeNull();
    expect(screen.getByTestId("focus-pending")).toHaveAttribute("aria-busy", "true");

    await act(async () => land());
    await waitFor(() => expect(screen.getByTestId("readiness-pct").textContent).toBe("0 of 2 concepts ready")); // mean of 60 and 30
    expect(unlinkedNote()).toBeNull();
    expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Recursion$/ })).toBeTruthy();
    expect(screen.queryByTestId("focus-pending")).toBeNull();
  });
});

describe("StudyHub's roadmap and Up Next follow the selected exam", () => {
  const ALL = ["var", "loop", "rec", "arr"];
  /** The concepts on the roadmap, in reading order. */
  const tiles = () =>
    within(conceptList()).queryAllByTestId(/^tile-(?!actions-)/).map(t => t.getAttribute("data-testid")!.slice(5));
  /** Whether a tile's concept is selected: its select button's pressed state
   *  (the tile itself is not a control; it also holds the "..." button). */
  const pressed = (id: string) => screen.getByTestId(`study-tile-select-${id}`).getAttribute("aria-pressed");
  /** Each column's name and "mastered/total". */
  const columns = () =>
    [...conceptList().querySelectorAll('[data-flip^="col:"]')].map(col => col.firstElementChild!.firstElementChild!.textContent);
  /** Nothing of a tab change is left on the roadmap: no copy of a tile that went, no pinned transform or height. */
  const settled = () => {
    const roadmap = conceptList();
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
    // The hero says how many concepts are on the exam; the list is labelled for it.
    expect(screen.getByTestId("readiness-meta").textContent).toBe("Wed, Nov 18");
    expect(within(conceptList()).getByRole("heading", { level: 2 }).textContent).toBe("On this exam");
    expect(tiles()).toEqual(["loop", "rec"]);
    // Variables' column has nothing on the exam, so it is not shown; the two
    // that are count what they show (the fallback layers: one concept each).
    expect(columns()).toEqual(["Core Methods0/1", "Building On0/1"]);
    settled();
    // What is shown still works as before.
    fireEvent.click(screen.getByTestId("tile-loop"));
    expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Loops$/ })).toBeTruthy();
    fireEvent.click(screen.getByTestId("tile-actions-rec"));
    expect(within(screen.getByTestId("tile-rec")).getByRole("menu")).toBeTruthy();
  });

  it("counts one covered concept in the singular", async () => {
    linkExam2("loop");
    renderHub();
    await pickExam2();
    expect(screen.getByTestId("readiness-meta").textContent).toBe("Wed, Nov 18");
    expect(tiles()).toEqual(["loop"]);
  });

  it("changes the set with the tab, and shows the whole course for an exam with nothing linked", async () => {
    linkExam2("loop", "rec");
    renderHub();
    await pickExam2();
    expect(tiles()).toEqual(["loop", "rec"]);
    // Quiz 3 has nothing linked: every concept, no count, and a note that says why.
    fireEvent.click(scope(/Quiz 3/));
    expect(tiles()).toEqual(["arr", "var", "loop", "rec"]); // by depth, then name
    expect(columns()).toEqual(["Foundations1/2", "Core Methods0/1", "Building On0/1"]);
    expect(screen.getByTestId("readiness-meta").textContent).toBe("Fri, Nov 20");
    expect(within(conceptList()).getByRole("heading", { level: 2 }).textContent).toBe("Concepts");
    expect(screen.getByTestId("readiness-unlinked-note").textContent).toBe("No topics are linked to Quiz 3 yet.");
    expect(screen.getByText("Ready for Quiz 3")).toBeTruthy();
    expect(screen.queryByTestId("focus-fallback-note")).toBeNull();
    // Reduced motion (this suite's matchMedia): the new roadmap is simply there.
    settled();
    // Back on Exam 2 it is cut down again, in the same commit.
    fireEvent.click(scope(/Exam 2/));
    expect(tiles()).toEqual(["loop", "rec"]);
    expect(screen.queryByTestId("readiness-unlinked-note")).toBeNull();
    settled();
  });

  it("a selected concept does not outlive a change to an exam it is not on", async () => {
    linkExam2("loop", "rec");
    renderHub();
    await pickExam2();
    fireEvent.click(scope(/Quiz 3/));
    fireEvent.click(screen.getByTestId("tile-var"));
    expect(pressed("var")).toBe("true");
    expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Variables$/ })).toBeTruthy();
    fireEvent.click(scope(/Exam 2/));
    expect(screen.queryByTestId("tile-var")).toBeNull();
    // Up Next is the exam's queue again, not the concept that is no longer shown.
    expect(within(screen.getByTestId("focus-card")).getByText("Do this next")).toBeTruthy();
    expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Recursion$/ })).toBeTruthy();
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
    fireEvent.click(scope(/Exam 1/));
    expect(screen.getByText("Exam 1 coverage")).toBeTruthy();
    expect(screen.queryByText(/^Ready for/)).toBeNull();
    expect(screen.queryByTestId("readiness-unlinked-note")).toBeNull();
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 2 concepts ready"); // mean of 96 and 60
    expect(screen.getByTestId("readiness-meta").textContent).toBe("Sun, Nov 1");
    expect(tiles()).toEqual(["var", "loop"]);
    // Up Next is Loops, the one concept on it still to master.
    expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Loops$/ })).toBeTruthy();
  });

  it("shows the whole course when no exam is selected at all", async () => {
    vi.mocked(api.getAllAssignments).mockResolvedValue({ assignments: [] });
    linkExam2("loop", "rec");
    renderHub();
    await screen.findByText("CS101 Mastery");
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 4 concepts ready");
    expect(screen.queryByTestId("readiness-meta")).toBeNull();
    expect(within(conceptList()).getByRole("heading", { level: 2 }).textContent).toBe("Concepts");
    expect(screen.queryByTestId("readiness-unlinked-note")).toBeNull();
    expect(tiles()).toEqual(["arr", "var", "loop", "rec"]); // by depth, then name
  });

  it("Up Next is queued from the exam's concepts, and its actions start on that concept", async () => {
    // Over the whole course Recursion (struggling) is first. It is not on Exam 2.
    linkExam2("loop", "arr");
    renderHub();
    await pickExam2();
    const card = () => screen.getByTestId("focus-card");
    expect(within(card()).getByText("Do this next")).toBeTruthy();
    expect(within(card()).getByRole("heading", { name: "Keep going on Loops" })).toBeTruthy();
    expect(within(card()).queryByText(/Recursion/)).toBeNull();
    expect(within(card()).getByRole("link", { name: "Start a quiz on Loops" }).getAttribute("href")).toContain("concept=loop");
    expect(within(card()).getByRole("link", { name: "flashcards" }).getAttribute("href"))
      .toBe("/flashcards?course=c1&concepts=Loops&start=1");
    expect(screen.queryByTestId("focus-fallback-note")).toBeNull();
    // The roadmap's "Next" mark is the same concept.
    expect(within(screen.getByTestId("tile-loop")).getByText("Next")).toBeTruthy();

    // Quiz 3 has nothing linked, so its Up Next is the course's: Recursion.
    fireEvent.click(scope(/Quiz 3/));
    expect(within(card()).getByRole("heading", { name: "Clear up Recursion" })).toBeTruthy();
    expect(within(card()).getByRole("link", { name: "Start a quiz on Recursion" }).getAttribute("href")).toContain("concept=rec");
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
    expect(within(card).getByText("Do this next")).toBeTruthy();
    expect(within(card).getByRole("heading", { name: /Recursion$/ })).toBeTruthy();
    // The roadmap is the exam's one concept; what is up next is not on it.
    expect(tiles()).toEqual(["var"]);
    // A clicked concept is not "from the rest of the course"; the line keeps
    // its first half, so the block does not change height.
    fireEvent.click(screen.getByTestId("tile-var"));
    expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Variables$/ })).toBeTruthy();
    expect(screen.getByTestId("focus-fallback-note").textContent).toBe("Everything on Exam 2 is proficient.");
  });

  describe("one change, not a replay", () => {
    const legendCounts = legendShown;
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
    const tab = (name: RegExp) => fireEvent.click(scope(name));

    it("a change of exam keeps the band and the Up Next block on the page, with the new exam's values", async () => {
      await threeTabs();
      renderHub();
      await hubLoaded();
      const section = hero();
      const figure = screen.getByTestId("readiness-pct");
      const card = screen.getByTestId("focus-card");
      expect(figure.textContent).toBe("1 of 4 concepts ready");

      // From All concepts to an exam is a change of exam too.
      await pickExam2();
      expect(hero()).toBe(section);
      expect(screen.getByTestId("readiness-pct")).toBe(figure);
      expect(screen.getByTestId("focus-card")).toBe(card);
      expect(figure.textContent).toBe("0 of 2 concepts ready");
      expect(screen.queryByText(COURSE_READINESS)).toBeNull();
      expect(legendCounts()).toEqual(["1 learning", "1 struggling"]);

      tab(/Exam 1/);
      // The same nodes, not a new band that replays its entrance.
      expect(hero()).toBe(section);
      expect(screen.getByTestId("readiness-pct")).toBe(figure);
      expect(screen.getByTestId("focus-card")).toBe(card);
      // Reduced motion (this suite): the new values are there at once.
      expect(figure.textContent).toBe("1 of 2 concepts ready");
      expect(screen.getByText("Exam 1 coverage")).toBeTruthy();
      expect(screen.queryByText("Ready for Exam 2")).toBeNull();
      expect(legendCounts()).toEqual(["1 mastered", "1 learning"]);
      expect(within(card).getByRole("heading", { name: /Loops$/ })).toBeTruthy();
      expect(within(card).queryByRole("heading", { name: /Recursion$/ })).toBeNull();

      tab(/Quiz 3/);
      expect(screen.getByTestId("readiness-pct")).toBe(figure);
      expect(figure.textContent).toBe("1 of 4 concepts ready");
      expect(screen.getByText("Ready for Quiz 3")).toBeTruthy();
      expect(legendCounts()).toEqual(["1 mastered", "1 learning", "1 struggling", "1 not started"]);

      // And back to the whole course, on the same nodes.
      tab(/All concepts/);
      expect(screen.getByTestId("readiness-pct")).toBe(figure);
      expect(figure.textContent).toBe("1 of 4 concepts ready");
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
      expect(selectedScope().map(b => b.textContent)).toEqual(["Exam 1Sun, Nov 11 of 2"]);
      expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 2 concepts ready");
      expect(screen.getByText("Exam 1 coverage")).toBeTruthy();
      expect(legendCounts()).toEqual(["1 mastered", "1 learning"]);
      expect(tiles()).toEqual(["var", "loop"]);
      expect(screen.getByTestId("readiness-meta").textContent).toBe("Sun, Nov 1");
      expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Loops$/ })).toBeTruthy();
      // One row selected, one of each label, no copies left anywhere.
      expect(selectedScope()).toHaveLength(1);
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
      const section = hero();
      const figure = screen.getByTestId("readiness-pct");
      pickCourse("MA225");
      await screen.findByTestId("tile-lim");
      expect(hero()).not.toBe(section);
      expect(screen.getByTestId("readiness-pct")).not.toBe(figure);
      expect(screen.getByTestId("readiness-pct").textContent).toBe("0 of 1 concept ready");
    });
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
  const tab = (name: RegExp) => fireEvent.click(scope(name));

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
    expect(screen.getByTestId("readiness-pct").textContent).toBe("0 of 2 concepts ready");

    tab(/Exam 1/);
    // The count is the new exam's at once; the new label is in, the old one is a copy on its way out.
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 2 concepts ready");
    const texts = copies().map(c => c.textContent);
    expect(texts).toContain("Ready for Exam 2");
    // The date changed, the pace went (Exam 1 is past), the legend's "1
    // struggling" went (the legend shows only the states the concepts are
    // in), and so did the Up Next body and the concept group that held Recursion.
    expect(copies()).toHaveLength(6);
    expect(texts).toContain("Wed, Nov 18");
    expect(texts).toContain("One concept every five days gets you to all 2.");
    expect(texts.filter(t => /^\d+ (mastered|learning|struggling|not started)$/.test(t ?? ""))).toEqual(["1 struggling"]);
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
    for (const el of [label, body]) expect(on(el).map(phaseOf)).toEqual([HUB_IN]);
    // "1 mastered" is a legend entry of its own: it arrives whole, as new things do, a beat behind.
    expect(on(screen.getByRole("button", { name: /^1\s*Mastered$/i })).map(phaseOf)).toEqual([HUB_IN_LATE]);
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
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 2 concepts ready");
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
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 2 concepts ready");
    expect(screen.getByText("Exam 1 coverage")).toBeTruthy();
    expect(screen.getAllByTestId(/^tile-(?!actions-)/).map(t => t.getAttribute("data-testid"))).toEqual(["tile-var", "tile-loop"]);
    expect(selectedScope().map(b => b.textContent)).toEqual(["Exam 1Sun, Nov 11 of 2"]);
  });
});

describe("StudyHub shows only what its data backs", () => {
  it("Focus follows learner-next due[]", async () => {
    const planned = (node_id: string, concept_name: string, reason: "due" | "ready") => ({
      node_id, concept_name, course_id: "c1", reason, p_known: 0.5, band: "develop" as const,
      due_at: reason === "due" ? "2026-11-07T12:00:00Z" : null, open_misconceptions: 0,
    });
    // Due: Arrays (unexplored in the graph fixture); ready: Loops — Focus
    // should prefer Arrays as Up Next.
    vi.mocked(getStudyNext).mockResolvedValue({
      due: [planned("arr", "Arrays", "due")],
      misconceptions: [],
      ready: [planned("loop", "Loops", "ready")],
    });
    renderHub();
    await hubLoaded();
    await waitFor(() => expect(getStudyNext).toHaveBeenCalledWith("u1", "c1"));
    await waitFor(() => expect(within(screen.getByTestId("focus-card")).getByRole("heading", { name: /Arrays$/ })).toBeTruthy());
    expect(within(screen.getByTestId("focus-card")).getByText("Do this next")).toBeTruthy();
  });

  it("a tile's ... tooltip names what its menu offers", async () => {
    renderHub();
    await hubLoaded();
    expect(screen.getByTestId("tile-actions-loop").getAttribute("title")).toBe("Quiz, flashcards or Clov for this concept");
    cleanup();

    flagState.hideQuiz = true;
    try {
      renderHub();
      await hubLoaded();
      expect(screen.getByTestId("tile-actions-loop").getAttribute("title")).toBe("Flashcards or Clov for this concept");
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
    // No exams yet (the first read is still out): add one from the sidebar.
    fireEvent.click(await screen.findByRole("button", { name: "Add an exam or quiz" }));
    const dlg = screen.getByRole("dialog", { name: "Exams and deadlines" });
    fireEvent.change(within(dlg).getByLabelText("Name"), { target: { value: "Final" } });
    fireEvent.click(within(dlg).getByText("Save Dates"));
    expect(await findScope(/Final/)).toBeTruthy();
    await act(async () => { landFirstRead(); });
    expect(scope(/Final/)).toBeTruthy();
  });

  it("a goal saved while the daily read is down still shows as the goal", async () => {
    vi.mocked(getStudyDaily).mockRejectedValue(new Error("down"));
    renderHub();
    await hubLoaded();
    // The server's default until a read answers.
    expect(screen.getByTestId("daily-goal-compact").textContent).toBe("Today0 of 30 minDaily goal");
    fireEvent.click(screen.getByTestId("daily-goal-compact"));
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
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 4 concepts ready");
    // The card still counts toward its concept; only its date is unreadable.
    fireEvent.click(screen.getByTestId("tile-actions-loop"));
    expect(within(screen.getByRole("menu")).getByRole("menuitem", { name: "1 Flashcards" })).toBeTruthy();
  });

  it("a course with no concepts shows no readiness figure, not 0%", async () => {
    vi.mocked(api.getGraph).mockResolvedValue({ nodes: [], edges: [], stats: {} });
    renderHub();
    await hubLoaded();
    expect(screen.getByTestId("readiness-pct").textContent).toBe("No concepts yet");
    expect(screen.queryByText(/^0 of/)).toBeNull();
    // No number to qualify, so no note about the exam either.
    expect(screen.queryByTestId("readiness-unlinked-note")).toBeNull();
    // Nothing to draw or filter either; the block beside it says why.
    const band = hero();
    expect(within(band).queryByRole("img")).toBeNull();
    expect(within(band).queryByRole("button", { name: /Mastered/ })).toBeNull();
    expect(within(band).getByTestId("focus-empty").textContent).toContain("Upload course material in the Library");
    expect(within(band).getByRole("link", { name: "Open the Library" }).getAttribute("href")).toBe("/library");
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
    expect(screen.getByTestId("readiness-pace").textContent).toBe("Up 15% this week.");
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
  });

  it("the hub still works when the dates cannot be read", async () => {
    vi.mocked(api.getAllAssignments).mockRejectedValue(new Error("calendar is down"));
    renderHub();
    // No exam to speak for: the course's own mastery, and every other panel.
    expect(await screen.findByText("CS101 Mastery")).toBeTruthy();
    expect(screen.getByTestId("readiness-pct").textContent).toBe("1 of 4 concepts ready");
    // All concepts is the one row; adding an exam is still offered, editing none is not.
    expect(within(screen.getByRole("navigation", SCOPES)).getAllByRole("button").map(b => b.textContent)).toEqual(["All concepts4 concepts1 of 4"]);
    expect(screen.queryByRole("heading", { name: "Exams" })).toBeNull();
    expect(screen.getByRole("button", { name: "Add an exam or quiz" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Edit dates" })).toBeNull();
    for (const id of ["var", "loop", "rec", "arr"]) expect(screen.getByTestId(`tile-${id}`)).toBeTruthy();
  });
});

describe("StudyHub saves exams and deadlines", () => {
  const FINAL = { id: "fin", user_id: "u1", title: "Final", due_date: iso(15), assignment_type: "exam", course_id: "c1" };
  /** Adds a row named `name` in the dates editor and saves it. */
  const addExam = (name: string) => {
    fireEvent.click(screen.getByRole("button", { name: "Add an exam or quiz" }));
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
    expect(screen.getByTestId("readiness-pct").textContent).toBe("0 of 1 concept ready");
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
    await findScope(/Final/);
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
    fireEvent.click(screen.getByRole("button", { name: "Edit dates" }));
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

describe("StudyHub's Pick up row and exam-day forecast", () => {
  it("offers the unfinished quiz, the guide part read and the last Clov chat, each a whole-card link", async () => {
    vi.mocked(fetchQuizV2Resume).mockResolvedValue({
      session: { id: "s9", title: null } as never, progress: { answered: 2, total: 8 }, concepts: [{ concept_id: "loop", name: "Loops" }] as never,
    });
    vi.mocked(listGuides).mockResolvedValue({ guides: [{
      id: "g1", title: "CS101 guide", course_id: "c1", scope_kind: "course", scope_label: "Whole course", status: "ready",
      generated_at: "2026-11-01T12:00:00Z", created_at: "2026-11-01T12:00:00Z", saved_at: null, new_materials: 0, goal: "exam_prep", depth: "standard",
      bars: [{ title: "Loops", tier: "learning", weight: 1, read: true }, { title: "Recursion", tier: "struggling", weight: 1, read: false }],
      counts: { sections: 2, blocks: 4, practice: 1, minutes: 8 },
    }] as never });
    vi.mocked(api.getSessions).mockResolvedValue({ sessions: [
      { id: "t1", topic: "Recursion help", mode: "socratic", course_id: "c1", started_at: new Date(2026, 10, 7, 9).toISOString(), ended_at: null, message_count: 4, is_active: false },
      { id: "t0", topic: "Other course", mode: "socratic", course_id: "c2", started_at: new Date(2026, 10, 8, 9).toISOString(), ended_at: null, message_count: 4, is_active: false },
    ] } as never);
    renderHub();
    await hubLoaded();
    const row = await screen.findByRole("region", { name: "Pick up where you left off" });
    await waitFor(() => expect(within(row).getAllByRole("link")).toHaveLength(3));
    expect(within(row).getByRole("link", { name: "Resume: Loops quiz" }).getAttribute("href")).toMatch(/^\/quiz\/session\/s9\?/);
    expect(within(row).getByRole("link", { name: "Continue: CS101 guide" }).textContent).toContain("Section 2 of 2");
    expect(within(row).getByRole("link", { name: "Open: Recursion help" }).getAttribute("href")).toBe("/learn?resume=t1");
    // The guide is the Study guide card's status line too.
    expect(screen.getByTestId("study-tool-status-guide").textContent).toBe("Section 2 of 2");
    expect(fetchQuizV2Resume).toHaveBeenCalledWith("u1", "c1");
  });

  it("with nothing open, fills every slot with the next thing to start there", async () => {
    vi.mocked(listAttempts).mockResolvedValue({ total: 0, limit: 100, offset: 0, attempts: [] });
    vi.mocked(fetchQuizV2Resume).mockResolvedValue(null as never);
    vi.mocked(api.getSessions).mockResolvedValue({ sessions: [] } as never);
    renderHub();
    await hubLoaded();
    const row = await screen.findByRole("region", { name: "Pick up where you left off" });
    await waitFor(() => expect(within(row).getAllByRole("link")).toHaveLength(3));
    const names = within(row).getAllByRole("link").map(a => a.getAttribute("aria-label"));
    expect(names[0]).toMatch(/^Start: .* quiz$/);
    expect(names[1]).toMatch(/^New: /);
    expect(names[2]).toMatch(/^Start: Ask Clov/);
  });

  it("after a finished quiz, the quiz card starts a new one, not the old one's results", async () => {
    vi.mocked(fetchQuizV2Resume).mockResolvedValue(null as never);
    vi.mocked(fetchQuizV2History).mockResolvedValue({ sessions: [{
      id: "done1", course_id: "c1", title: "Recursion quiz", status: "completed",
      answered: 10, correct: 7, concepts: [],
      created_at: new Date(2026, 10, 8, 9).toISOString(), completed_at: new Date(2026, 10, 8, 9, 10).toISOString(),
    }] } as never);
    renderHub();
    await hubLoaded();
    const row = await screen.findByRole("region", { name: "Pick up where you left off" });
    await waitFor(() => expect(within(row).getAllByRole("link")).toHaveLength(3));
    const quiz = within(row).getAllByRole("link")[0];
    expect(quiz.getAttribute("aria-label")).toMatch(/^Start: .* quiz$/);
    expect(quiz.getAttribute("href")).not.toContain("done1");
    expect(quiz.textContent).toContain("Last score 70%");
  });

  it("keeps three cards when quiz and Clov are hidden, and reads neither", async () => {
    vi.mocked(listAttempts).mockResolvedValue({ total: 0, limit: 100, offset: 0, attempts: [] });
    flagState.hideQuiz = true;
    flagState.flags = { hide_tutor: "on" };
    try {
      renderHub();
      await hubLoaded();
      const row = await screen.findByRole("region", { name: "Pick up where you left off" });
      const names = within(row).getAllByRole("link").map(a => a.getAttribute("aria-label") ?? "");
      // The guide's slot, then the flashcards in the hidden tools' place.
      expect(names).toHaveLength(2);
      expect(names[0]).toMatch(/^New: /);
      expect(names[1]).toMatch(/^Open: .* flashcards$/);
      expect(names.some(n => /quiz|Clov/.test(n))).toBe(false);
      expect(fetchQuizV2Resume).not.toHaveBeenCalled();
      expect(api.getSessions).not.toHaveBeenCalled();
    } finally {
      flagState.hideQuiz = false;
      flagState.flags = {};
    }
  });

  it("says what would fade by exam day, from the exam's own forecast", async () => {
    vi.mocked(getTopicChecklist).mockResolvedValue(withLinks({ topics: [
      topic("t-var", "Variables", null, "var", ["e2"]),
      topic("t-loop", "Loops", null, "loop", ["e2"]),
    ], needs_refresh: false }) as never);
    vi.mocked(getStudyReadiness).mockResolvedValue({
      assessment_id: "e2", title: "Exam 2", date: iso(18), exam_at: iso(18), readiness: 0.7, readiness_on_exam_day: 0.5,
      concepts: [{ node_id: "var", skill: 0.96, skill_on_exam_day: 0.7 }, { node_id: "loop", skill: 0.6, skill_on_exam_day: 0.5 }],
    });
    renderHub();
    await hubLoaded();
    await pickExam2();
    await waitFor(() => expect(screen.getByTestId("readiness-pace").textContent).toBe(
      "One concept every ten days gets you to all 2. If you stopped now, reviews would fade to about 0 of 2 by exam day.",
    ));
    expect(getStudyReadiness).toHaveBeenCalledWith("u1", "c1", "e2");
  });
});
