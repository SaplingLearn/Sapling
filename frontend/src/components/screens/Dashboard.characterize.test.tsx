// @vitest-environment jsdom
/**
 * Characterization of the dashboard's load + render behaviour, pinned before
 * the complexity split: what load() puts on screen (the graph header, the
 * graph's nodes and edges, Today's plan), the error/Retry and loading
 * branches, the streak extras refresh, the stage's actions, the phone's graph
 * card and fullscreen, and the suggest dismiss. There is one layout (the side
 * rail): the desktop page is the graph stage, a phone gets one column.
 */

import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, within, fireEvent, act } from "@testing-library/react";
import type { EnrolledCourse } from "@/lib/api";

const push = vi.fn();
const replace = vi.fn();
let searchParams = new URLSearchParams();

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ push, replace }),
  useSearchParams: () => searchParams,
}));

vi.mock("@/context/UserContext", () => ({
  useUser: () => ({ userId: "u1", userReady: true, userName: "Ada Lovelace" }),
}));

const flagState = vi.hoisted(() => ({ flags: {} as Record<string, string> }));
vi.mock("@/context/FlagsContext", async (original) => ({
  ...await original<typeof import("@/context/FlagsContext")>(),
  useFlag: (key: string) => flagState.flags[key] ?? "off",
}));

vi.mock("@/lib/useIsMobile", () => ({ useIsMobile: vi.fn(() => false) }));

type KGProps = Record<string, unknown> & { onNodeClick?: (n: unknown) => void };
const kg = vi.hoisted(() => ({ renders: [] as KGProps[] }));
// The stage's concept box toasts its add/delete; the app always has the provider.
vi.mock("../ToastProvider", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
vi.mock("../graph/KnowledgeGraph", () => ({ useGraphColorMode: () => ["course", () => {}],
  KnowledgeGraph: (p: KGProps) => {
    kg.renders.push(p);
    return null;
  },
}));
type ModalProps = { open: boolean; onClose: () => void; onChanged: () => void };
const modal = vi.hoisted(() => ({ last: null as ModalProps | null }));
vi.mock("../ManageCoursesModal", () => ({
  ManageCoursesModal: (p: ModalProps) => {
    modal.last = p;
    return p.open ? <div data-testid="stub-courses-modal" /> : null;
  },
}));
vi.mock("../dashboard/DashboardSkeleton", () => ({ DashboardSkeleton: () => <div data-testid="stub-skeleton" /> }));
vi.mock("../Icon", () => ({ Icon: () => null }));

vi.mock("@/lib/api", () => ({
  getGraph: vi.fn(),
  getCourses: vi.fn(),
  getUpcomingAssignments: vi.fn(),
  getSessions: vi.fn(),
  getRecommendations: vi.fn(),
  fetchActivity: vi.fn(),
  fetchGamificationMe: vi.fn(),
}));
vi.mock("@/lib/studyApi", () => ({
  getStudyNext: vi.fn(),
  getStudyDaily: vi.fn(),
  setStudyDailyGoal: vi.fn(),
}));

import { Dashboard } from "./Dashboard";
import {
  fetchActivity,
  fetchGamificationMe,
  getCourses,
  getGraph,
  getRecommendations,
  getSessions,
  getUpcomingAssignments,
} from "@/lib/api";
import { getStudyNext } from "@/lib/studyApi";
import { useIsMobile } from "@/lib/useIsMobile";

// Wed 4 Mar 2026, 12:00 local.
const NOW = new Date(2026, 2, 4, 12, 0, 0);

function course(code: string, color: string | null = null): EnrolledCourse {
  return {
    enrollment_id: `e-${code}`,
    course_id: `c-${code}`,
    course_code: code,
    course_name: code,
    school: "BU",
    department: "CS",
    color,
    nickname: null,
    node_count: 0,
    enrolled_at: "2025-08-25",
    term: "Spring 2026",
  };
}

function apiNode(id: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    concept_name: name,
    mastery_score: 0.3,
    mastery_tier: "learning",
    times_studied: 2,
    last_studied_at: null,
    subject: "CS-101",
    course_id: "c-CS-101",
    is_subject_root: false,
    ...overrides,
  };
}

const graphResult = (overrides: Record<string, unknown> = {}) => ({
  nodes: [apiNode("n1", "Recursion"), apiNode("n2", "Loops"), apiNode("root", "CS-101", { is_subject_root: true })],
  edges: [{ source: "n1", target: "n2", strength: 0.5, relationship_type: "prereq", extra: "dropped" }],
  stats: {},
  ...overrides,
});

const mainGraph = () => [...kg.renders].reverse().find((p) => "onHoverCourse" in p)!;
const fullscreenGraph = () => [...kg.renders].reverse().find((p) => !("onHoverCourse" in p))!;

beforeEach(() => {
  flagState.flags = {};
  searchParams = new URLSearchParams();
  kg.renders = [];
  modal.last = null;
  window.localStorage.clear();
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(NOW);

  vi.mocked(useIsMobile).mockReturnValue(false);
  vi.mocked(getGraph).mockResolvedValue(graphResult() as never);
  vi.mocked(getCourses).mockResolvedValue({ courses: [course("CS-101", "#123456"), course("MA-201")] });
  vi.mocked(getUpcomingAssignments).mockResolvedValue({ assignments: [] });
  vi.mocked(getSessions).mockResolvedValue({ sessions: [] });
  vi.mocked(getRecommendations).mockResolvedValue({ recommendations: [] });
  vi.mocked(getStudyNext).mockResolvedValue({ due: [], misconceptions: [], ready: [] });
  vi.mocked(fetchActivity).mockResolvedValue({ week: [] } as never);
  vi.mocked(fetchGamificationMe).mockResolvedValue(null as never);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

describe("Dashboard load → screen", () => {
  it("falls back to the non-root node count when stats.total_nodes is absent", async () => {
    render(<Dashboard />);
    expect(await screen.findByText("2 concepts across 2 courses")).toBeInTheDocument();
  });

  it("maps graph stats into the header", async () => {
    vi.mocked(getGraph).mockResolvedValue(graphResult({
      stats: { streak: 3, mastered: 4, total_nodes: 9, learning: 2, struggling: 1, unexplored: 2 },
    }) as never);
    render(<Dashboard />);
    expect(await screen.findByText("9 concepts across 2 courses")).toBeInTheDocument();
  });

  it("maps nodes with the enrolled courses and strips edges to the graph's fields", async () => {
    render(<Dashboard />);
    await screen.findByText(/concepts? across/);
    const g = mainGraph();
    const nodes = g.nodes as { id: string; color: string; course_id: string }[];
    expect(nodes.map((n) => n.id)).toEqual(["n1", "n2", "root"]);
    // apiToGraphNode resolved the course colour off the enrolled list.
    expect(nodes[0].color).toBe("#123456");
    expect(g.edges).toEqual([{ source: "n1", target: "n2", strength: 0.5, relationship_type: "prereq" }]);
  });

  it("a failed learner-next and recommendations fetch is swallowed: the rest of the dashboard renders", async () => {
    vi.mocked(getStudyNext).mockRejectedValue(new Error("503"));
    vi.mocked(getRecommendations).mockRejectedValue(new Error("recs down"));
    render(<Dashboard />);
    expect(await screen.findByText("2 concepts across 2 courses")).toBeInTheDocument();
    expect(screen.getByTestId("dashboard-today-column")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load dashboard")).toBeNull();
  });


});

describe("Dashboard loading + error branches", () => {
  it("shows the skeleton while the first load is out", async () => {
    vi.mocked(getGraph).mockReturnValue(new Promise(() => {}) as never);
    render(<Dashboard />);
    expect(await screen.findByTestId("stub-skeleton")).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-today-column")).toBeNull();
  });

  it("a revisit paints the last answer at once and refreshes underneath (read cache)", async () => {
    const first = render(<Dashboard />);
    await screen.findByTestId("dashboard-today-column");
    first.unmount();
    vi.mocked(getGraph).mockReturnValue(new Promise(() => {}) as never);
    render(<Dashboard />);
    // The first render, before any read answers: no skeleton frame.
    expect(screen.queryByTestId("stub-skeleton")).toBeNull();
    expect(screen.getByTestId("dashboard-today-column")).toBeInTheDocument();
    expect(getGraph).toHaveBeenCalledTimes(2);
  });

  it("a failed load shows the error with Retry, and Retry reloads", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(getGraph).mockRejectedValueOnce(new Error("boom"));
    render(<Dashboard />);
    expect(await screen.findByText("Couldn't load dashboard")).toBeInTheDocument();
    expect(screen.getByText("Error: boom")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByTestId("dashboard-today-column")).toBeInTheDocument();
    expect(getGraph).toHaveBeenCalledTimes(2);
    err.mockRestore();
  });

  it("a failed reload keeps the loaded dashboard on screen", async () => {
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Dashboard />);
    await screen.findByTestId("dashboard-today-column");
    vi.mocked(getGraph).mockRejectedValueOnce(new Error("later"));
    await act(async () => { modal.last!.onChanged(); });
    await waitFor(() => expect(getGraph).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId("dashboard-today-column")).toBeInTheDocument();
    expect(screen.queryByText("Couldn't load dashboard")).toBeNull();
    err.mockRestore();
  });
});

describe("Dashboard streak extras", () => {
  it("fetches the extras with every load and shows the best streak", async () => {
    vi.mocked(fetchGamificationMe).mockResolvedValue({ longest_streak: 7 } as never);
    render(<Dashboard />);
    const streak = await screen.findByTestId("dashboard-streak");
    await waitFor(() => expect(within(streak).getByText("best 7")).toBeInTheDocument());
    // Once on mount (the read cache joins a read already in flight).
    expect(fetchActivity).toHaveBeenCalledTimes(1);
    expect(fetchActivity).toHaveBeenCalledWith("u1");
    expect(fetchGamificationMe).toHaveBeenCalledTimes(1);

    // A course change re-reads them with the rest of the dashboard.
    await act(async () => { modal.last!.onChanged(); });
    await waitFor(() => expect(fetchActivity).toHaveBeenCalledTimes(2));
    expect(getGraph).toHaveBeenCalledTimes(2);
  });

  it("extras failures are swallowed", async () => {
    vi.mocked(fetchActivity).mockRejectedValue(new Error("x"));
    vi.mocked(fetchGamificationMe).mockRejectedValue(new Error("y"));
    render(<Dashboard />);
    const streak = await screen.findByTestId("dashboard-streak");
    expect(within(streak).queryByText(/^best/)).toBeNull();
  });
});

describe("Dashboard actions and the phone's graph card", () => {
  it("the stage's actions route and Manage opens the Courses & Semesters hub", async () => {
    render(<Dashboard />);
    await screen.findByTestId("dashboard-today-column");
    fireEvent.click(screen.getByTestId("dashboard-action-calendar"));
    expect(push).toHaveBeenLastCalledWith("/calendar");
    fireEvent.click(screen.getByTestId("dashboard-action-start"));
    expect(push).toHaveBeenLastCalledWith("/learn");
    expect(screen.queryByTestId("stub-courses-modal")).toBeNull();
    fireEvent.click(screen.getByTestId("dashboard-courses-manage"));
    expect(screen.getByTestId("stub-courses-modal")).toBeInTheDocument();
    act(() => modal.last!.onClose());
    expect(screen.queryByTestId("stub-courses-modal")).toBeNull();
  });

  it("phone: a node click opens its concept card in place (Learn this is in the card), never a page", async () => {
    vi.mocked(useIsMobile).mockReturnValue(true);
    render(<Dashboard />);
    await screen.findByText(/concepts? across/);
    const node = (mainGraph().nodes as { id: string }[])[0];
    expect(mainGraph().tooltip).toBe(false);
    act(() => mainGraph().onNodeClick!(node));
    expect(mainGraph().highlightId).toBe(node.id);
    expect(push).not.toHaveBeenCalled();
  });

  it("phone: ?node= opens that concept's card (a quiz coming back)", async () => {
    vi.mocked(useIsMobile).mockReturnValue(true);
    searchParams = new URLSearchParams("node=n1");
    render(<Dashboard />);
    await screen.findByText(/concepts? across/);
    await waitFor(() => expect(mainGraph().highlightId).toBe("n1"));
  });

  it("phone: the graph card carries the courses key", async () => {
    vi.mocked(useIsMobile).mockReturnValue(true);
    render(<Dashboard />);
    await screen.findByText(/concepts? across/);
    expect(screen.getAllByTestId("dashboard-graph").length).toBeGreaterThan(0);
    expect(screen.getByTestId("dashboard-courses-key")).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-stage")).toBeNull();
  });
});

describe("Dashboard stage and phone column", () => {
  it("desktop: the graph stage, with the actions and today column at the right and no courses key", async () => {
    render(<Dashboard />);
    expect(await screen.findByTestId("dashboard-today-column")).toBeInTheDocument();
    expect(screen.getByTestId("dashboard-action-start")).toBeInTheDocument();
    expect(screen.getByTestId("dashboard-stage")).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-courses-key")).toBeNull();
  });

  it("Today's plan quizzes the graph's weakest concept when learner-next fails", async () => {
    vi.mocked(getStudyNext).mockRejectedValue(new Error("503"));
    render(<Dashboard />);
    expect(await screen.findByTestId("dashboard-plan-quiz")).toHaveTextContent("Quiz: Recursion");
  });

  it("Today's plan quizzes learner-next's first concept", async () => {
    vi.mocked(getStudyNext).mockResolvedValue({
      due: [],
      misconceptions: [],
      ready: [{
        node_id: "n2", concept_name: "Loops", course_id: "c-CS-101", reason: "ready",
        p_known: 0.4, band: "develop", due_at: null, open_misconceptions: 0,
      }],
    });
    render(<Dashboard />);
    const quiz = await screen.findByTestId("dashboard-plan-quiz");
    await waitFor(() => expect(quiz).toHaveTextContent("Quiz: Loops"));
    expect(quiz).toHaveTextContent("ready to learn");
    // One read feeds Learn-next and the plan; the graph ranking is never asked.
    expect(getStudyNext).toHaveBeenCalledTimes(1);
    expect(getRecommendations).not.toHaveBeenCalled();
    fireEvent.click(quiz);
    expect(push).toHaveBeenCalledWith(expect.stringContaining("concept=n2"));
  });

  it("mobile: Start learning button in the main column, no greeting-row actions", async () => {
    vi.mocked(useIsMobile).mockReturnValue(true);
    render(<Dashboard />);
    await screen.findByTestId("dashboard-today-column");
    expect(screen.queryByTestId("dashboard-action-start")).toBeNull();
    fireEvent.click(screen.getByText("Start learning"));
    expect(push).toHaveBeenCalledWith("/learn");
  });
});

describe("Dashboard fullscreen graph", () => {
  it("phone: opens, closes on Escape and on the close button, and a node click opens its card there", async () => {
    vi.mocked(useIsMobile).mockReturnValue(true);
    render(<Dashboard />);
    await screen.findByText(/concepts? across/);
    fireEvent.click(screen.getByRole("button", { name: "Fullscreen graph" }));
    expect(screen.getByText("Press Esc to exit")).toBeInTheDocument();
    expect(fullscreenGraph().width).toBe(1200);

    fireEvent.keyDown(document, { key: "Enter" });
    expect(screen.getByText("Press Esc to exit")).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByText("Press Esc to exit")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Fullscreen graph" }));
    const header = screen.getByText("Press Esc to exit").parentElement!.parentElement as HTMLElement;
    fireEvent.click(within(header).getByRole("button"));
    expect(screen.queryByText("Press Esc to exit")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Fullscreen graph" }));
    const node = (fullscreenGraph().nodes as { id: string }[])[0];
    act(() => fullscreenGraph().onNodeClick!(node));
    expect(screen.getByText("Press Esc to exit")).toBeInTheDocument();
    expect(fullscreenGraph().highlightId).toBe(node.id);
    expect(push).not.toHaveBeenCalled();
  });
});

describe("Dashboard suggest card", () => {
  it("dismiss hides the card and drops only ?suggest from the URL", async () => {
    searchParams = new URLSearchParams("suggest=Recursion&tab=x");
    render(<Dashboard />);
    expect(await screen.findByText("Try this next:")).toBeInTheDocument();
    expect(mainGraph().highlightId).toBe("n1");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(screen.queryByText("Try this next:")).toBeNull();
    expect(replace).toHaveBeenCalledWith("/dashboard?tab=x");
  });

  it("dismiss with no other params returns to the bare dashboard", async () => {
    searchParams = new URLSearchParams("suggest=Recursion");
    render(<Dashboard />);
    fireEvent.click(await screen.findByText("Dismiss"));
    expect(replace).toHaveBeenCalledWith("/dashboard");
  });

  it("an unknown suggestion renders no card", async () => {
    searchParams = new URLSearchParams("suggest=Nope");
    render(<Dashboard />);
    await screen.findByText(/concepts? across/);
    expect(screen.queryByText("Try this next:")).toBeNull();
    expect(mainGraph().highlightId).toBeUndefined();
  });
});
