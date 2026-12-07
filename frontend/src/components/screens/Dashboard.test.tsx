// @vitest-environment jsdom
/**
 * Active-semester scoping of the dashboard course list (#360):
 *   1. DEFAULT = ALL SEMESTERS: with nothing stored, every enrolled course is
 *      visible and the graph is fetched unscoped, exactly once — nothing
 *      auto-resolves a default term (the e2e lane vetoed that: an auto-picked
 *      term hid cross-term fixtures).
 *   2. A semester previously chosen in the Courses & Semesters hub (persisted
 *      in localStorage) scopes both the panel and the graph fetch to that term.
 *   3. A picked term that scopes to zero courses keeps the CoursesKey mounted
 *      so its "Nothing enrolled this semester." empty state is reachable.
 *
 * There is no separate "current vs. archive" split — the semester selector (the
 * ManageCoursesModal term tabs, stubbed here) is the single source of truth.
 * The graph, modals and skeleton are stubbed — this exercises the scoped
 * course list only.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within, act } from "@testing-library/react";
import type { EnrolledCourse } from "@/lib/api";
import { ACTIVE_SEMESTER_STORAGE_KEY } from "@/lib/useActiveSemester";

const push = vi.fn();

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ push, replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const userState = vi.hoisted(() => ({ name: "Ada" }));
vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", userReady: true, userName: userState.name }),
}));

vi.mock("@/lib/useIsMobile", () => ({ useIsMobile: () => false }));
// Spec §13 A126: the shell's "retention check due" read (nothing due by default).
const retention = vi.hoisted(() => ({ due: false, courseIds: [] as string[] }));
vi.mock("@/context/RetentionDueContext", async (original) => ({
  ...await original<typeof import("@/context/RetentionDueContext")>(),
  useRetentionDue: () => ({ ...retention, refresh: () => {} }),
}));
// The nav flags (#620): none set, loaded, unless a case hides Study.
const navFlags = vi.hoisted(() => ({ flags: {} as Record<string, string>, ready: true }));
vi.mock("@/context/FlagsContext", async (original) => ({
  ...await original<typeof import("@/context/FlagsContext")>(),
  useFlagMap: () => navFlags,
}));
// "topnav" renders the legacy My Courses panel, the easiest surface to assert
// on; the CoursesKey empty-state test flips this to "sidebar".
const layoutState = vi.hoisted(() => ({ pref: "topnav" }));
vi.mock("@/lib/useLayoutPref", () => ({ useLayoutPref: () => [layoutState.pref, vi.fn()] }));

// The stage's concept box toasts its add/delete; the app always has the provider.
vi.mock("../ToastProvider", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("../graph/KnowledgeGraph", () => ({ useGraphColorMode: () => ["course", () => {}], KnowledgeGraph: () => null }));
vi.mock("../ManageCoursesModal", () => ({ ManageCoursesModal: () => null }));
vi.mock("../dashboard/DashboardSkeleton", () => ({ DashboardSkeleton: () => null }));
vi.mock("../MiniStat", () => ({ MiniStat: () => null }));
vi.mock("../Icon", () => ({ Icon: () => null }));

vi.mock("@/lib/api", () => ({
  getGraph: vi.fn(),
  getCourses: vi.fn(),
  getUpcomingAssignments: vi.fn(),
  getSessions: vi.fn(),
  getRecommendations: vi.fn(),
  fetchActivity: vi.fn(async () => ({ week: [] })),
  fetchGamificationMe: vi.fn(async () => null),
}));

import { Dashboard } from "./Dashboard";
import {
  getCourses,
  getGraph,
  getRecommendations,
  getSessions,
  getUpcomingAssignments,
} from "@/lib/api";

const mockedGetCourses = vi.mocked(getCourses);

function course(code: string, term: string): EnrolledCourse {
  return {
    enrollment_id: `e-${code}`,
    course_id: `c-${code}`,
    course_code: code,
    course_name: code,
    school: "BU",
    department: "CS",
    color: null,
    nickname: null,
    node_count: 0,
    enrolled_at: "2025-08-25",
    term,
  };
}

beforeEach(() => {
  layoutState.pref = "topnav";
  userState.name = "Ada";
  retention.due = false;
  retention.courseIds = [];
  navFlags.flags = {};
  navFlags.ready = true;
  window.localStorage.clear();
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(new Date(2026, 2, 1));

  vi.mocked(getGraph).mockResolvedValue({ nodes: [], edges: [], stats: {} });
  vi.mocked(getUpcomingAssignments).mockResolvedValue({ assignments: [] });
  vi.mocked(getSessions).mockResolvedValue({ sessions: [] });
  vi.mocked(getRecommendations).mockResolvedValue({ recommendations: [] });
  mockedGetCourses.mockResolvedValue({
    courses: [course("BIO-101", "Spring 2026"), course("PSY-110", "Fall 2025")],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

// The "My courses" card. Course codes also appear in the graph legend, so
// panel assertions have to be scoped.
const panel = () => within(screen.getByText("My courses").closest(".card") as HTMLElement);

describe("Dashboard course list by active semester", () => {
  it("defaults to All semesters: every course visible, one unscoped fetch", async () => {
    render(<Dashboard />);

    // Nothing stored → All semesters: BOTH terms' courses render.
    await waitFor(() => expect(panel().getByText("BIO-101")).toBeInTheDocument());
    expect(panel().getByText("PSY-110")).toBeInTheDocument();

    // No current/archive split any more.
    expect(screen.queryByRole("button", { name: /archive/i })).toBeNull();

    // No auto-default resolution: exactly one fetch, unscoped — never an
    // unscoped-then-scoped double, never a silently picked term.
    expect(getGraph).toHaveBeenCalledTimes(1);
    expect(getGraph).toHaveBeenCalledWith("u1", undefined);
  });

  it("loads unscoped in a single pass when the user has no courses", async () => {
    mockedGetCourses.mockResolvedValue({ courses: [] });

    render(<Dashboard />);

    await waitFor(() => expect(screen.getByText("No enrolled courses yet.")).toBeInTheDocument());
    expect(getGraph).toHaveBeenCalledTimes(1);
    expect(getGraph).toHaveBeenCalledWith("u1", undefined);
  });

  it("scopes the list and the graph fetch to a semester chosen from storage", async () => {
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Fall 2025");

    render(<Dashboard />);

    await waitFor(() => expect(panel().getByText("PSY-110")).toBeInTheDocument());
    expect(screen.queryByText("BIO-101")).toBeNull();
    // The graph is fetched scoped to the stored term, no unscoped first pass.
    expect(getGraph).toHaveBeenCalledWith("u1", "Fall 2025");
    expect(getGraph).not.toHaveBeenCalledWith("u1", undefined);
  });

  it("shows the course-list empty state when the active semester has no courses", async () => {
    // Sidebar layout: the course list sits in the mastery card of the right column.
    layoutState.pref = "sidebar";
    // A stored semester none of the enrolled courses belong to → courseProgress
    // is empty, but courses exist, so the course list says so (and keeps its
    // "Courses · Manage →" link to switch semester) while the graph key, with
    // nothing to key, stays away.
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Summer 2026");

    render(<Dashboard />);

    const card = await screen.findByTestId("dashboard-mastery");
    await waitFor(() => expect(within(card).getByText("Nothing enrolled this semester.")).toBeInTheDocument());
    expect(within(card).getByTestId("dashboard-courses-manage")).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-courses-key")).toBeNull();
  });
});

describe("Dashboard upcoming assignments", () => {
  it("drops a row with no due date instead of dating it 1970 and calling it overdue", async () => {
    vi.mocked(getUpcomingAssignments).mockResolvedValue({
      assignments: [
        { id: "a-dated", user_id: "u1", title: "Problem Set 4", due_date: "2026-03-05" },
        { id: "a-nodate", user_id: "u1", title: "Participation", due_date: null },
      ],
    });

    render(<Dashboard />);

    await waitFor(() => expect(screen.getAllByText("Problem Set 4").length).toBeGreaterThan(0));
    expect(screen.queryByText("Participation")).toBeNull();
  });
});

describe("Dashboard async races (#769)", () => {
  it("a slow load for the previous semester can't repaint over the newer one", async () => {
    let resolveStale!: (v: { recommendations: { concept_name: string }[] }) => void;
    vi.mocked(getRecommendations).mockImplementation(async (_u, semester) =>
      semester === "Fall 2025"
        ? { recommendations: [{ concept_name: "FRESH-REC" }] }
        : new Promise(res => { resolveStale = res; }),
    );

    render(<Dashboard />);
    await waitFor(() => expect(getRecommendations).toHaveBeenCalledWith("u1", undefined));

    // Switch term while the All-semesters load is still out.
    await act(async () => {
      window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Fall 2025");
      window.dispatchEvent(new Event("sapling-active-semester-change"));
    });
    expect(await screen.findByText("FRESH-REC")).toBeInTheDocument();

    await act(async () => { resolveStale({ recommendations: [{ concept_name: "STALE-REC" }] }); });
    expect(screen.queryByText("STALE-REC")).toBeNull();
    expect(screen.getByText("FRESH-REC")).toBeInTheDocument();
  });

  it("the quote hides again while a CHANGED greeting re-types", async () => {
    const { rerender } = render(<Dashboard />);
    const quote = () => screen.getByRole("heading", { level: 1 }).nextElementSibling as HTMLElement;
    await screen.findByText("My courses");
    // Flush the hero's passive effects (the Typewriter's interval) first —
    // advancing before they run would fast-forward nothing.
    await act(async () => {});

    await act(async () => { vi.advanceTimersByTime(5_000); });
    expect(quote()).toHaveAttribute("aria-hidden", "false");

    // The name arrives/changes after the first greeting settled.
    userState.name = "Grace Hopper";
    rerender(<Dashboard />);
    expect(quote()).toHaveAttribute("aria-hidden", "true");

    await act(async () => { vi.advanceTimersByTime(5_000); });
    expect(quote()).toHaveAttribute("aria-hidden", "false");
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Grace");
  });
});

describe("Dashboard retention-check notice (spec §13 A126)", () => {
  it.each(["topnav", "sidebar"])("is absent while nothing is due (%s layout)", async (pref) => {
    layoutState.pref = pref;
    render(<Dashboard />);
    await waitFor(() => expect(getGraph).toHaveBeenCalled());
    expect(screen.queryByTestId("dashboard-retention-due")).toBeNull();
  });

  it.each(["topnav", "sidebar"])("links to the due course's retention check (%s layout)", async (pref) => {
    layoutState.pref = pref;
    retention.due = true;
    retention.courseIds = ["c-BIO-101", "c-PSY-110"];
    render(<Dashboard />);
    const notice = await screen.findByTestId("dashboard-retention-due");
    expect(notice.textContent).toContain("A retention check is due.");
    fireEvent.click(within(notice).getByTestId("dashboard-retention-open"));
    // a nudge only: opening a check commits its pose, so the student opens it on Study
    expect(push).toHaveBeenCalledWith("/study?retention-course=c-BIO-101");
  });

  it.each(["topnav", "sidebar"])("never points at Study while hide_study hides it (%s layout)", async (pref) => {
    layoutState.pref = pref;
    retention.due = true;
    retention.courseIds = ["c-BIO-101"];
    navFlags.flags = { hide_study: "on" };
    render(<Dashboard />);
    await waitFor(() => expect(getGraph).toHaveBeenCalled());
    expect(screen.queryByTestId("dashboard-retention-due")).toBeNull();
  });

  it("waits for the flags before offering it, so a hidden Study never flashes a card", async () => {
    retention.due = true;
    retention.courseIds = ["c-BIO-101"];
    navFlags.ready = false;
    render(<Dashboard />);
    await waitFor(() => expect(getGraph).toHaveBeenCalled());
    expect(screen.queryByTestId("dashboard-retention-due")).toBeNull();
  });
});
