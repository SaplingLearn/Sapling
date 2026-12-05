// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi, beforeEach } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const push = vi.fn();
const replace = vi.fn();
const back = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace, back }) }));
vi.mock("@/context/UserContext", () => ({ useUser: () => ({ userId: "user_1", userReady: true }) }));
let flags: Record<string, string> = { graph_mode: "on" };
vi.mock("@/context/FlagsContext", () => ({
  useFlagMap: () => ({ flags, ready: true }),
  useFlag: (key: string) => flags[key] ?? "off",
}));
vi.mock("@/lib/useActiveSemester", () => ({ useActiveSemester: () => ["", vi.fn(), true] }));
const toast = { success: vi.fn(), error: vi.fn() };
vi.mock("../ToastProvider", () => ({ useToast: () => toast }));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: vi.fn(async () => ({ attempts: [] })) }));
vi.mock("../graph/useGraphSize", () => ({ useGraphSize: () => [() => {}, { w: 1200, h: 800 }] }));

const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
function dueIn(d: number) {
  const x = new Date();
  x.setDate(x.getDate() + d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}
const COURSE = { course_id: "c1", course_name: "Intro CS", course_code: "CS 111", color: "#60842c" };

vi.mock("@/lib/api", () => ({
  getSessions: vi.fn(async () => ({ sessions: [] })),
  addGraphNode: vi.fn(),
  deleteGraphNode: vi.fn(),
  getCourses: vi.fn(async () => ({ courses: [COURSE] })),
  getGraph: vi.fn(async () => ({
    nodes: [
      { id: "root", concept_name: "Intro CS", subject: "Intro CS", course_id: "c1", is_subject_root: true, mastery_tier: "subject_root", mastery_score: 0 },
      { id: "a", concept_name: "Variables", subject: "Intro CS", course_id: "c1", mastery_tier: "mastered", mastery_score: 0.9, last_studied_at: day(1) },
      { id: "b", concept_name: "Loops", subject: "Intro CS", course_id: "c1", mastery_tier: "learning", mastery_score: 0.5, last_studied_at: day(25) },
      { id: "c", concept_name: "Recursion", subject: "Intro CS", course_id: "c1", mastery_tier: "unexplored", mastery_score: 0 },
    ],
    edges: [
      { source: "a", target: "b", strength: 0.6, relationship_type: "prerequisite" },
      { source: "b", target: "c", strength: 0.6, relationship_type: "prerequisite" },
    ],
    stats: {},
  })),
  // The whole calendar: 25 homework rows first, so an exam past the 20th item still shows.
  getAllAssignments: vi.fn(async () => ({
    assignments: [
      ...Array.from({ length: 25 }, (_, i) => ({ id: `hw${i}`, user_id: "user_1", title: `HW ${i}`, course_id: "c1", due_date: dueIn(1), assignment_type: "homework" })),
      { id: "ex1", user_id: "user_1", title: "Final", course_id: "c1", due_date: dueIn(30), assignment_type: "exam" },
      { id: "old", user_id: "user_1", title: "Midterm", course_id: "c1", due_date: dueIn(-10), assignment_type: "exam" },
    ],
  })),
}));

// Graph Mode reads ONE endpoint now (`lib/graphMode/api.ts`), which answers
// the graph, the courses and every computed field the map draws. The server
// decides each concept's stage, so the fixture carries them.
vi.mock("@/lib/graphMode/api", () => ({
  getGraphMap: vi.fn(async () => ({
    nodes: [
      { id: "root", concept_name: "Intro CS", subject: "Intro CS", course_id: "c1", is_subject_root: true, mastery_tier: "subject_root", mastery_score: 0 },
      { id: "a", concept_name: "Variables", subject: "Intro CS", course_id: "c1", mastery_tier: "mastered", mastery_score: 0.9, last_studied_at: day(1),
        stage: "mastered", stage_reason: "75% or more.", needs: [], unlocks: ["b"], ready: false, signals: [] },
      { id: "b", concept_name: "Loops", subject: "Intro CS", course_id: "c1", mastery_tier: "learning", mastery_score: 0.5, last_studied_at: day(25),
        stage: "fading", stage_reason: "Not studied in 7+ days, so recall is slipping. A quick review resets the clock.", needs: ["a"], unlocks: ["c"], ready: false, signals: [] },
      { id: "c", concept_name: "Recursion", subject: "Intro CS", course_id: "c1", mastery_tier: "unexplored", mastery_score: 0,
        stage: "new", stage_reason: "Not started, and it builds on concepts that aren't mastered yet.", needs: ["b"], unlocks: [], ready: false, signals: [] },
    ],
    edges: [
      { source: "a", target: "b", strength: 0.6, relationship_type: "prerequisite" },
      { source: "b", target: "c", strength: 0.6, relationship_type: "prerequisite" },
    ],
    courses: [COURSE],
    exams: [{ id: "ex1", title: "Final", course_id: "c1", due: dueIn(30).slice(0, 10), days: 30, concept_ids: ["a", "b", "c"], coverage: "course" }],
    constants: { mastered: 0.75, review_after_days: 7, growing_week: 0.08, stage_names: {}, key_order: [] },
    stats: {},
  })),
}));

import { GraphModeScreen } from "./GraphModeScreen";
import { getGraphMap } from "@/lib/graphMode/api";
import { MASTERY_PALETTE } from "@/lib/graph/nodeStyle";
import { GRAPH_COLOR_STORAGE_KEY } from "@/lib/graph/colorMode";
import { clearLastGraph, rememberGraph } from "@/lib/graph/lastGraph";
import { readDashboardOrigin, rememberDashboardOrigin } from "@/lib/graphMode/href";

const clov = () => screen.getByTestId("graph-mode-clov-text");
const card = () => screen.getByTestId("stage-concept-card");
const circle = (id: string) =>
  document.querySelector(`[data-node-id="${id}"] [data-testid="graph-node-circle"]`);
const fillOf = (id: string) => circle(id)?.getAttribute("fill");

describe("GraphModeScreen", () => {
  afterEach(cleanup);
  beforeEach(() => {
    flags = { graph_mode: "on" };
    push.mockClear();
    replace.mockClear();
    back.mockClear();
    clearLastGraph();
    window.sessionStorage.clear();
    window.localStorage.clear();
  });

  it("sends a student without the flag back to the dashboard", () => {
    flags = {};
    render(<GraphModeScreen />);
    expect(replace).toHaveBeenCalledWith("/dashboard");
    expect(screen.queryByTestId("graph-mode")).toBeNull();
  });

  it("draws the map and tells Clov about a clicked concept", async () => {
    render(<GraphModeScreen />);
    const loops = await screen.findByRole("button", { name: "Loops, 50%" });
    fireEvent.click(loops);
    expect(clov().textContent).toMatch(/Loops is at 50%/);
  });

  it("routes to a concept through what it still needs", async () => {
    render(<GraphModeScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Recursion, 0%" }));
    fireEvent.click(within(card()).getByRole("button", { name: "Route here" }));
    // Choosing a map tool closes the card so the map shows the route.
    await waitFor(() => expect(screen.queryByTestId("stage-concept-card")).toBeNull());
    expect(screen.getByTestId("graph-mode-route-card").textContent).toMatch(/Route to Recursion.*2 stops/);
    fireEvent.click(within(screen.getByTestId("graph-mode-route-card")).getByRole("button", { name: "Clear" }));
    expect(screen.queryByTestId("graph-mode-route-card")).toBeNull();
  });

  it("what-if says what mastering a concept would open", async () => {
    render(<GraphModeScreen />);
    await screen.findByRole("button", { name: "Loops, 50%" });
    fireEvent.click(screen.getByRole("button", { name: "What if" }));
    fireEvent.click(screen.getByRole("button", { name: "Loops, 50%" }));
    expect(clov().textContent).toMatch(/If you mastered Loops, 1 concept would open up: Recursion/);
  });

  it("filters the map from the key and opens Learn from a chip", async () => {
    render(<GraphModeScreen />);
    await screen.findByRole("button", { name: "Loops, 50%" });
    const key = screen.getByRole("region", { name: "Key" });
    fireEvent.click(within(key).getByRole("button", { name: /Fading/ }));
    await waitFor(() => expect(clov().textContent).toMatch(/^Fading: Loops/));
    fireEvent.click(screen.getByRole("button", { name: "Review Loops" }));
    expect(push).toHaveBeenCalledWith(expect.stringContaining("/learn?topic=Loops"));
  });

  it("leaves out the tutor chips when Tutor is hidden", async () => {
    flags = { graph_mode: "on", hide_tutor: "on" };
    render(<GraphModeScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Recursion, 0%" }));
    expect(screen.queryByRole("button", { name: /^Start Recursion/ })).toBeNull();
    expect(within(card()).queryByRole("button", { name: /Learn this/ })).toBeNull();
    expect(within(card()).getByRole("button", { name: /Quick quiz/ })).toBeTruthy();
    expect(within(card()).getByRole("button", { name: "Route here" })).toBeTruthy();
  });

  it("opens the home graph's concept card on a click, in the shared status words", async () => {
    render(<GraphModeScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Loops, 50%" }));
    const c = card();
    expect(c.getAttribute("data-card-state")).toBe("open");
    // Studied 25 days ago: Fading, as on the map and in the key.
    expect(within(c).getByTestId("stage-concept-card-status").textContent).toMatch(/^Fading · Studied/);
    expect(within(c).getByTestId("stage-concept-card-links").textContent).toBe("Needed first 1Unlocks 1");
    expect(within(c).getByRole("button", { name: /Learn this/ })).toBeTruthy();
    // Its one prerequisite is mastered: nothing weak underneath to trace.
    expect(within(c).queryByRole("button", { name: "What's under this?" })).toBeNull();
    expect(within(c).getByRole("button", { name: "What if I master this?" })).toBeTruthy();
    fireEvent.click(within(c).getByRole("button", { name: /Quick quiz/ }));
    const href = new URL(push.mock.calls[0][0], "http://x");
    expect(href.searchParams.get("return")).toBe("/dashboard/graph?node=b");
  });

  it("leaves Quick quiz off the card when Quiz is hidden", async () => {
    flags = { graph_mode: "on", hide_quiz: "on" };
    render(<GraphModeScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Loops, 50%" }));
    expect(within(card()).queryByRole("button", { name: /Quick quiz/ })).toBeNull();
    expect(within(card()).getByRole("button", { name: /Learn this/ })).toBeTruthy();
  });

  it("comes back from a quiz with that concept's card open (?node=)", async () => {
    window.history.replaceState(null, "", "/dashboard/graph?node=b");
    try {
      render(<GraphModeScreen />);
      await waitFor(() => expect(card().getAttribute("data-card-state")).toBe("open"));
      expect(within(card()).getByRole("heading", { name: "Loops" })).toBeTruthy();
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("opens with both top panels up, on Ready now, without fading the map", async () => {
    render(<GraphModeScreen />);
    await screen.findByRole("button", { name: "Loops, 50%" });
    const ready = screen.getByRole("region", { name: "Ready now" });
    expect(ready.textContent).not.toMatch(/top \d+ of/);
    expect(ready.textContent).toMatch(/Loops/);
    // Nothing is faded until a lens is picked.
    for (const g of document.querySelectorAll("[data-gm-node]")) expect(g.getAttribute("opacity")).toBe("1");
  });

  it("compresses each top panel to one line and opens it again", async () => {
    render(<GraphModeScreen />);
    await screen.findByRole("button", { name: "Loops, 50%" });
    fireEvent.click(screen.getByRole("button", { name: "Compress Lenses" }));
    const lenses = screen.getByRole("group", { name: "Lenses, compressed" });
    // The lenses still work from the compressed bar.
    fireEvent.click(within(lenses).getByRole("button", { name: "By exam day" }));
    expect(screen.getByRole("region", { name: "By exam day" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Compress By exam day" }));
    expect(screen.getByRole("group", { name: "By exam day, compressed" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open Lenses" }));
    expect(screen.getByRole("region", { name: "Lenses" })).toBeTruthy();
  });

  it("finds an upcoming exam anywhere on the calendar, never a past one", async () => {
    render(<GraphModeScreen />);
    await screen.findByRole("button", { name: "Loops, 50%" });
    const lenses = screen.getByRole("region", { name: "Lenses" });
    expect(within(lenses).getByRole("button", { name: /By exam day/ }).textContent).toMatch(/Intro CS Final|CS 111 Final/);
  });
  // ── Coming back to the dashboard (docs/design/graph-mode-handoff.md §2) ──

  it("Exit returns to the dashboard with the selected concept's card open", async () => {
    render(<GraphModeScreen />);
    expect((await screen.findByTestId("graph-mode-exit")).getAttribute("href")).toBe("/dashboard");
    fireEvent.click(screen.getByRole("button", { name: "Loops, 50%" }));
    expect(screen.getByTestId("graph-mode-exit").getAttribute("href")).toBe("/dashboard?node=b");
  });

  it("Exit goes back when the dashboard is the entry behind it, and pushes when it is not", async () => {
    render(<GraphModeScreen />);
    fireEvent.click(await screen.findByRole("button", { name: "Loops, 50%" }));
    // Deep-linked (a quiz coming back): nothing remembered, so let the link navigate.
    const exit = screen.getByTestId("graph-mode-exit");
    expect(fireEvent.click(exit)).toBe(true);
    expect(back).not.toHaveBeenCalled();

    // Arrived from the dashboard on this same concept: reuse that entry.
    rememberDashboardOrigin("/dashboard?node=b");
    expect(fireEvent.click(exit)).toBe(false);
    expect(back).toHaveBeenCalledTimes(1);
    expect(readDashboardOrigin()).toBeNull();

    // Arrived from the dashboard, but the student has since picked another
    // concept: going back would open the wrong card, so push the new URL.
    rememberDashboardOrigin("/dashboard?node=a");
    expect(fireEvent.click(exit)).toBe(true);
    expect(back).toHaveBeenCalledTimes(1);
  });
  it("the search box opens pre-filled with the dashboard's query", async () => {
    window.history.replaceState(null, "", "/dashboard/graph?q=Recur");
    try {
      render(<GraphModeScreen />);
      await screen.findByRole("button", { name: "Loops, 50%" });
      await waitFor(() => expect(screen.getByTestId("graph-mode-search")).toHaveValue("Recur"));
      expect(within(screen.getByRole("listbox", { name: "Matching concepts" })).getByText("Recursion")).toBeTruthy();
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });

  it("reads the map for the term the dashboard handed over, not this device's stored one", async () => {
    window.history.replaceState(null, "", "/dashboard/graph?semester=Fall+2025");
    try {
      render(<GraphModeScreen />);
      await screen.findByRole("button", { name: "Loops, 50%" });
      expect(getGraphMap).toHaveBeenCalledWith("user_1", "Fall 2025");
    } finally {
      window.history.replaceState(null, "", "/");
    }
  });
  it("honours the colour mode the dashboard stored, course roots keeping their own colour", async () => {
    window.localStorage.setItem(GRAPH_COLOR_STORAGE_KEY, "mastery");
    try {
      render(<GraphModeScreen />);
      await screen.findByRole("button", { name: "Loops, 50%" });
      await waitFor(() => expect(screen.getByTestId("graph-mode-canvas").getAttribute("data-color-mode")).toBe("mastery"));
      // A concept takes its tier's colour, fully opaque (the hue carries the tier).
      expect(fillOf("b")).toBe(MASTERY_PALETTE.learning);
      expect(circle("b")?.getAttribute("fill-opacity")).toBe("1");
      expect(fillOf("a")).toBe(MASTERY_PALETTE.mastered);
      expect(fillOf("c")).toBe(MASTERY_PALETTE.unexplored);
      // The course root keeps its course colour, as on the dashboard.
      expect(fillOf("root")).toBe("#60842c");
    } finally {
      window.localStorage.clear();
    }
  });

  it("draws course colours when nothing is stored, the tier carried as opacity", async () => {
    render(<GraphModeScreen />);
    await screen.findByRole("button", { name: "Loops, 50%" });
    expect(screen.getByTestId("graph-mode-canvas").getAttribute("data-color-mode")).toBe("course");
    expect(fillOf("b")).not.toBe(MASTERY_PALETTE.learning);
    expect(circle("b")?.getAttribute("fill-opacity")).not.toBe("1");
  });
  it("draws the dashboard's last graph while its own load is in flight, without statuses", async () => {
    // A load that never settles, so the preview is what is on screen.
    vi.mocked(getGraphMap).mockImplementationOnce(() => new Promise(() => {}));
    rememberGraph({
      semester: "",
      nodes: [
        { id: "root", name: "Intro CS", subject: "Intro CS", course_id: "c1", is_subject_root: true, mastery_tier: "unexplored", mastery_score: 0, color: "#60842c" },
        { id: "b", name: "Loops", subject: "Intro CS", course_id: "c1", mastery_tier: "learning", mastery_score: 0.5, color: "#60842c" },
      ],
      edges: [],
    });
    render(<GraphModeScreen />);
    // The map is drawn from what the dashboard already held …
    await screen.findByRole("button", { name: "Loops, 50%" });
    expect(screen.getByTestId("graph-mode-pending")).toBeTruthy();
    // … but nothing that needs the real load: no status tiles, no lenses, no key.
    expect(screen.queryByTestId("graph-mode-status-tile")).toBeNull();
    expect(screen.queryByRole("region", { name: "Lenses" })).toBeNull();
    expect(screen.queryByRole("region", { name: "Key" })).toBeNull();
    // Exit is still there: a student is never trapped on a loading map.
    expect(screen.getByTestId("graph-mode-exit")).toBeTruthy();
  });

  it("draws nothing but the loading line when no dashboard graph was read", async () => {
    vi.mocked(getGraphMap).mockImplementationOnce(() => new Promise(() => {}));
    render(<GraphModeScreen />);
    expect(await screen.findByText("Drawing your map…")).toBeTruthy();
    expect(screen.queryByTestId("graph-mode-canvas")).toBeNull();
  });
});
