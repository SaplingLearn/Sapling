// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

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
vi.mock("@/lib/api", () => ({
  getSessions: vi.fn(async () => ({ sessions: [] })),
  addGraphNode: vi.fn(),
  deleteGraphNode: vi.fn(),
}));

const day = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
function dueIn(d: number) {
  const x = new Date();
  x.setDate(x.getDate() + d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
}
const CS = { course_id: "c1", course_name: "Intro CS", course_code: "CS 111", color: "#60842c" };
const MA = { course_id: "c2", course_name: "Discrete Maths", course_code: "MA 293", color: "#3e6f8a" };
const base = { subject: "Intro CS", course_id: "c1", signals: [], slip: null, further: 0, further_open: 0, ago: null, tools: [] };

// The map as the server answers it: every status, list and count arrives
// computed, so the fixture carries them and the screen derives none.
const MAP = () => ({
  nodes: [
    { id: "root", concept_name: "Intro CS", subject: "Intro CS", course_id: "c1", is_subject_root: true, mastery_tier: "subject_root", mastery_score: 0 },
    { id: "root2", concept_name: "Discrete Maths", subject: "Discrete Maths", course_id: "c2", is_subject_root: true, mastery_tier: "subject_root", mastery_score: 0 },
    { ...base, id: "a", concept_name: "Variables", mastery_tier: "mastered", mastery_score: 0.9, last_studied_at: day(1), ago: 1,
      stage: "mastered", stage_reason: "80% or more.", needs: [], unlocks: ["b"], ready: false, further: 2, further_open: 2 },
    { ...base, id: "b", concept_name: "Loops", mastery_tier: "learning", mastery_score: 0.5, last_studied_at: day(25), ago: 25,
      stage: "fading", stage_reason: "Not studied in 25 days, so recall is slipping.", needs: ["a"], unlocks: ["c"], ready: false,
      further: 1, further_open: 1, tools: ["what_if"], slip: { exam_id: "ex1", then: 0.3, at_risk: true } },
    { ...base, id: "c", concept_name: "Recursion", mastery_tier: "unexplored", mastery_score: 0,
      stage: "new", stage_reason: "Not started, and it builds on concepts you're not proficient in yet.", needs: ["b"], unlocks: [], ready: false,
      tools: ["route", "what_if"] },
    { ...base, id: "d", concept_name: "Sets", subject: "Discrete Maths", course_id: "c2", mastery_tier: "unexplored", mastery_score: 0,
      stage: "ready", stage_reason: "Not started, and you're proficient in everything it builds on.", needs: [], unlocks: ["e"], ready: true,
      further: 1, further_open: 1, tools: ["what_if"] },
    { ...base, id: "e", concept_name: "Induction", subject: "Discrete Maths", course_id: "c2", mastery_tier: "unexplored", mastery_score: 0,
      stage: "ready", stage_reason: "Not started, and you're proficient in everything it builds on.", needs: ["d"], unlocks: [], ready: true },
  ],
  edges: [
    { source: "a", target: "b", strength: 0.6, relationship_type: "prerequisite" },
    { source: "b", target: "c", strength: 0.6, relationship_type: "prerequisite" },
    { source: "d", target: "e", strength: 0.6, relationship_type: "prerequisite" },
  ],
  courses: [CS, MA],
  exams: [
    { id: "ex1", title: "Final", course_id: "c1", due: dueIn(30), days: 30, concept_ids: ["a", "b", "c"], coverage: "course" },
    { id: "ex2", title: "Midterm", course_id: "c2", due: dueIn(40), days: 40, concept_ids: ["d"], coverage: "topics" },
  ],
  lenses: {
    ready: { ids: ["e", "d"], count: 2, by_course: { c1: 0, c2: 2 } },
    exam: {
      count: 1,
      exams: [
        { id: "ex1", at_risk: ["b"], then: { a: 0.88, b: 0.3, c: 0 }, rows: [{ concept_id: "b", now: 0.5, then: 0.3 }] },
        { id: "ex2", at_risk: [], then: { d: 0 }, rows: [] },
      ],
    },
    bridges: { count: 1 },
  },
  bridges: [{ id: "br1", a: "c", b: "e", why: "Both prove a step from the one before it.", strength: 0.8 }],
  plan: [{ node_id: "e", source: "what_if", added_at: day(0) }],
  constants: { mastered: 0.8, review_after_days: 7, growing_week: 0.08, pretend: 0.8, stage_names: {}, key_order: [] },
  stats: {},
});

vi.mock("@/lib/graphMode/api", () => ({
  getGraphMap: vi.fn(async () => MAP()),
  getRoute: vi.fn(async () => ({ stops: [{ id: "b", minutes: 15 }, { id: "c", minutes: 25 }], total_minutes: 40, from_id: "a", skipped_ids: [] })),
  getTrace: vi.fn(async () => ({ chain: null })),
  getWhatIf: vi.fn(async () => ({ opens: ["c"], course_avgs: [{ course_id: "c1", before: 0.47, after: 0.57 }] })),
  addToPlan: vi.fn(async () => ({ added: ["b"], already: [] })),
  reportEvent: vi.fn(),
  startClov: vi.fn(async (_u: string, _t: string, _c: string | undefined, _m: string, _x: unknown, h: { onToken?: (d: string) => void; onSession?: (id: string) => void }) => {
    h.onSession?.("s1");
    h.onToken?.("Loops repeat ");
    return { session_id: "s1", reply: "Loops repeat a block." };
  }),
  askClov: vi.fn(async (_s: string, _u: string, _m: string, _c: unknown, _t: string, h: { onToken?: (d: string) => void; onRetract?: (r: string) => void }) => {
    h.onToken?.("They stop whe");
    h.onRetract?.("leak");
    h.onToken?.("A loop ends ");
    return { reply: "A loop ends when its test fails." };
  }),
}));

import { GraphModeScreen } from "./GraphModeScreen";
import { addToPlan, askClov, getGraphMap, getRoute, getWhatIf, reportEvent, startClov } from "@/lib/graphMode/api";
import { MASTERY_PALETTE } from "@/lib/graph/nodeStyle";
import { GRAPH_COLOR_STORAGE_KEY } from "@/lib/graph/colorMode";
import { clearLastGraph, rememberGraph } from "@/lib/graph/lastGraph";
import { readDashboardOrigin, rememberDashboardOrigin, takeExitFocus } from "@/lib/graphMode/href";

const clov = () => screen.getByTestId("graph-mode-clov-text");
const card = () => screen.getByTestId("stage-concept-card");
const circle = (id: string) => document.querySelector<SVGPathElement>(`[data-node-id="${id}"] [data-testid="graph-node-circle"]`);
const node = (id: string) => document.querySelector<HTMLElement>(`[data-testid="graph-node"][data-node-id="${id}"]`)!;
const opened = async () => screen.findByRole("button", { name: "Loops, 50%" });

describe("GraphModeScreen", () => {
  afterEach(cleanup);
  beforeEach(() => {
    flags = { graph_mode: "on" };
    vi.clearAllMocks();
    clearLastGraph();
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState(null, "", "/dashboard/graph");
  });

  it("sends a student without the flag back to the dashboard", () => {
    flags = {};
    render(<GraphModeScreen />);
    expect(replace).toHaveBeenCalledWith("/dashboard");
    expect(screen.queryByTestId("graph-mode")).toBeNull();
  });

  it("fills the window over the app shell and reads the map in one call", async () => {
    render(<GraphModeScreen />);
    await opened();
    expect(screen.getByTestId("graph-mode").parentElement).toBe(document.body);
    expect(getGraphMap).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { level: 1, name: "Graph Mode" })).toBeTruthy();
  });

  it("reports that it was opened, once, with the map's size and nothing else", async () => {
    render(<GraphModeScreen />);
    await opened();
    const map = MAP();
    const courses = map.nodes.filter((n) => "is_subject_root" in n && n.is_subject_root).length;
    expect(vi.mocked(reportEvent).mock.calls).toEqual([[expect.any(String), { event: "opened", concepts: map.nodes.length - courses, courses }]]);
  });

  it("opens on Ready now with the server's list, plan items tagged", async () => {
    render(<GraphModeScreen />);
    await opened();
    const lenses = screen.getByRole("region", { name: "Lenses" });
    expect(within(lenses).getByRole("button", { name: /Ready now/ }).getAttribute("aria-pressed")).toBe("true");
    expect(within(lenses).getByRole("button", { name: /Ready now/ }).textContent).toContain("2 you can learn next");
    const rows = within(screen.getByRole("region", { name: "Ready now" })).getAllByRole("listitem");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringMatching(/^Induction.*MA 293.*Not started.*In your plan/),
      expect.stringMatching(/^Sets.*Unlocks 1 more/),
    ]);
    // What is not ready dims; the hub wears the lens's count.
    expect(node("b").style.opacity).toBe("0.18");
    expect(node("d").style.opacity).toBe("1");
    expect(within(node("root2")).getByTestId("graph-mode-hub-badge").textContent).toBe("2 ready now");
  });

  it("tells Clov about a clicked concept and opens its card", async () => {
    render(<GraphModeScreen />);
    fireEvent.click(await opened());
    expect(clov().textContent).toMatch(/Loops is at 50%\. Not studied in 25 days/);
    expect(within(card()).getByRole("heading", { name: "Loops" })).toBeTruthy();
    expect(within(card()).getByTestId("stage-concept-card-status").textContent).toMatch(/^Fading/);
    expect(within(card()).getByTestId("stage-concept-card-links").textContent).toBe("Needed first 1Unlocks 1");
    // Only the tools the server says answer for it.
    const tools = within(card()).getByTestId("graph-mode-card-tools");
    expect(within(tools).getAllByRole("button").map((b) => b.textContent?.trim())).toEqual(["What if I master this?"]);
  });

  it("draws a route the server answered, and clears it", async () => {
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "Recursion, 0%" }));
    fireEvent.click(within(card()).getByRole("button", { name: "Route here" }));
    const bar = await screen.findByTestId("graph-mode-route-card");
    expect(getRoute).toHaveBeenCalledWith("user_1", "c", undefined);
    expect(bar.textContent).toMatch(/Route to Recursion2 stops · ~40 min/);
    expect(screen.getAllByTestId("graph-mode-route-pin")).toHaveLength(2);
    expect(screen.getByTestId("graph-mode-route-line")).toBeTruthy();
    fireEvent.click(within(bar).getByRole("button", { name: "Clear the route" }));
    expect(screen.queryByTestId("graph-mode-route-card")).toBeNull();
  });

  it("pretends with What if, then stores the pick as the plan", async () => {
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "What if" }));
    expect(screen.getByTestId("graph-mode-whatif-card").textContent).toMatch(/^Pretend\. Nothing is saved\.Done$/);
    fireEvent.click(screen.getByRole("button", { name: "Loops, 50%" }));
    await waitFor(() => expect(screen.getByTestId("graph-mode-whatif-card").textContent).toMatch(/If you masteredLoopsOpens 1 concept · CS 111 47% → 57%/));
    expect(getWhatIf).toHaveBeenLastCalledWith("user_1", ["b"], undefined);
    expect(screen.queryByTestId("stage-concept-card")).toBeNull();
    expect(within(node("b")).getByTestId("graph-mode-picked")).toBeTruthy();
    fireEvent.click(within(screen.getByTestId("graph-mode-whatif-card")).getByRole("button", { name: "Plan these" }));
    await waitFor(() => expect(addToPlan).toHaveBeenCalledWith("user_1", ["b"], "what_if"));
    await waitFor(() => expect(screen.getByTestId("graph-mode-toast").textContent).toMatch(/Added 1 concept to your plan/));
    expect(getGraphMap).toHaveBeenCalledTimes(2);
  });

  it("shows By exam day from the server's forecast", async () => {
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(within(screen.getByRole("region", { name: "Lenses" })).getByRole("button", { name: /By exam day/ }));
    const result = screen.getByRole("region", { name: "By exam day" });
    // Picking a lens is reported by its key alone.
    expect(vi.mocked(reportEvent)).toHaveBeenLastCalledWith(expect.any(String), { event: "lens", lens: "exam" });
    expect(result.textContent).toMatch(/in 30 days/);
    expect(result.textContent).toMatch(/Covers all of CS 111\. In the 30 days before it, these slip the most:/);
    expect(within(result).getByRole("listitem").textContent).toMatch(/Loops50% → 30%/);
    expect(within(node("root")).getByTestId("graph-mode-hub-badge").textContent).toMatch(/^Final .* · 1 slipping$/);
    // Slipping before the picked exam is drawn as Fading.
    expect(document.querySelector('[data-testid="graph-mode-status-tile"][data-node-id="b"]')?.getAttribute("data-stage")).toBe("fading");
    fireEvent.click(within(result).getByRole("button", { name: /MA 293/ }));
    expect(result.textContent).toMatch(/Nothing on it slips before then\./);
  });

  it("draws a stored bridge's arc when its row is pointed at", async () => {
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(within(screen.getByRole("region", { name: "Lenses" })).getByRole("button", { name: /Bridges/ }));
    const row = within(screen.getByRole("region", { name: "Bridges" })).getByTestId("graph-mode-bridge-row");
    expect(row.textContent).toMatch(/Recursion0%from Induction·MA 293 · 0%Both prove a step/);
    // Clov opens the lens on the first bridge, so its arc is drawn at once;
    // pointing at a row keeps it there.
    fireEvent.pointerEnter(row);
    expect(screen.getByTestId("graph-mode-bridge-arc")).toBeTruthy();
    expect(screen.getAllByTestId("graph-mode-bridge-pill")[0].textContent).toBe("same idea");
  });

  it("filters the map to one status from the Key", async () => {
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(screen.getByRole("tab", { name: "Key" }));
    const key = screen.getByRole("region", { name: "Key" });
    expect(within(key).getByRole("button", { name: /Fading/ }).textContent).toBe("Fading1");
    fireEvent.click(within(key).getByRole("button", { name: /Fading/ }));
    expect(clov().textContent).toMatch(/Loops/);
    expect(node("b").style.opacity).toBe("1");
    expect(node("a").style.opacity).toBe("0.13");
    expect(key.textContent).toMatch(/Showing Fading only/);
  });

  it("compresses, hides and reopens its panels", async () => {
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "Compress Lenses" }));
    const mini = screen.getByRole("group", { name: "Lenses, compressed" });
    fireEvent.click(within(mini).getByRole("button", { name: "By exam day" }));
    expect(screen.getByRole("region", { name: "By exam day" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open Lenses" }));
    expect(screen.getByRole("region", { name: "Lenses" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Compress all panels" }));
    expect(screen.getByRole("group", { name: "Lenses, compressed" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Map, compressed" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Open Clov" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Open all panels" }));
    expect(screen.getByRole("region", { name: "Lenses" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Hide panels" }));
    expect(screen.getByRole("region", { name: "Lenses" }).getAttribute("data-on")).toBe("false");
    await waitFor(() => expect(screen.getByRole("toolbar", { name: "Map tools" }).getAttribute("data-on")).toBe("true"));
    fireEvent.click(screen.getByRole("button", { name: "Show panels" }));
  });

  it("leaves for the dashboard with the open concept", async () => {
    render(<GraphModeScreen />);
    fireEvent.click(await opened());
    const exit = screen.getByTestId("graph-mode-exit");
    expect(exit.getAttribute("href")).toBe("/dashboard?node=b");
    rememberDashboardOrigin("/dashboard?node=b");
    fireEvent.click(exit);
    // Opened from a link (nothing to morph back to): a .25s fade, then the page changes.
    expect(back).not.toHaveBeenCalled();
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
    expect(readDashboardOrigin()).toBeNull();
    // The dashboard then gives focus back to its Graph Mode link.
    expect(takeExitFocus()).toBe(true);
  });

  it("leaves once, however often Exit is pressed while the fade runs", async () => {
    render(<GraphModeScreen />);
    fireEvent.click(await opened());
    const exit = screen.getByTestId("graph-mode-exit");
    rememberDashboardOrigin("/dashboard?node=b");
    fireEvent.click(exit);
    fireEvent.click(exit);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(back).toHaveBeenCalledTimes(1));
    await new Promise((r) => setTimeout(r, 400));
    expect(back).toHaveBeenCalledTimes(1);
    // A second press would have pushed the dashboard on top of the entry back.
    expect(push).not.toHaveBeenCalled();
  });

  it("clears a what-if's answer while the next pick is asked, and when that fails", async () => {
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "What if" }));
    fireEvent.click(screen.getByRole("button", { name: "Loops, 50%" }));
    const bar = () => screen.getByTestId("graph-mode-whatif-card").textContent;
    await waitFor(() => expect(bar()).toMatch(/Opens 1 concept · CS 111 47% → 57%/));
    let fail: (e: Error) => void = () => {};
    vi.mocked(getWhatIf).mockImplementationOnce(() => new Promise((_, no) => { fail = no; }));
    fireEvent.click(screen.getByRole("button", { name: "Sets, 0%" }));
    // On its way: the last pick's answer is gone, and the map says it is asking.
    expect(bar()).toMatch(/Opens nothing new yet/);
    expect(bar()).not.toMatch(/47%/);
    expect(screen.getByTestId("graph-mode-asking").textContent).toBe("Working out what it opens…");
    fail(new Error("down"));
    await waitFor(() => expect(screen.getByTestId("graph-mode-toast").textContent).toBe("That what-if didn't load. Try again."));
    expect(bar()).toMatch(/If you masteredLoopsSets/);
    expect(bar()).not.toMatch(/Opens 1|47%/);
    expect(screen.getByTestId("graph-mode-asking").textContent).toBe("");
  });

  it("says a route is on its way once the card has closed for it", async () => {
    let answer: (v: unknown) => void = () => {};
    vi.mocked(getRoute).mockImplementationOnce(() => new Promise((r) => { answer = r; }) as never);
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "Recursion, 0%" }));
    fireEvent.click(within(card()).getByRole("button", { name: "Route here" }));
    const asking = screen.getByTestId("graph-mode-asking");
    expect(asking.getAttribute("role")).toBe("status");
    expect(asking.textContent).toBe("Finding your route…");
    expect(screen.getByTestId("graph-mode-map-layers").getAttribute("aria-busy")).toBe("true");
    answer({ stops: [{ id: "b", minutes: 15 }, { id: "c", minutes: 25 }], total_minutes: 40, from_id: "a", skipped_ids: [] });
    await screen.findByTestId("graph-mode-route-card");
    expect(asking.textContent).toBe("");
    expect(screen.getByTestId("graph-mode-map-layers").getAttribute("aria-busy")).toBeNull();
  });

  it("puts the panels and the tools before the map, whose nodes are one tab stop", async () => {
    render(<GraphModeScreen />);
    const loops = await opened();
    const buttons = screen.getAllByTestId("graph-mode-node");
    expect(buttons.filter((b) => b.tabIndex === 0)).toHaveLength(1);
    // Exit and the lenses come before every concept in the tab order.
    const after = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(after(screen.getByTestId("graph-mode-exit"), buttons[0])).toBe(true);
    expect(after(screen.getByRole("region", { name: "Lenses" }), buttons[0])).toBe(true);
    // The arrows move between the nodes, by where they sit; the stop follows.
    act(() => loops.focus());
    expect(loops.tabIndex).toBe(0);
    const from = document.activeElement;
    fireEvent.keyDown(loops, { key: "End" });
    expect(document.activeElement).not.toBe(from);
    expect((document.activeElement as HTMLElement).tabIndex).toBe(0);
    expect(loops.tabIndex).toBe(-1);
    // Enter or a click still opens the card, as before.
    fireEvent.click(document.activeElement as HTMLElement);
    expect(card()).toBeTruthy();
  });

  it("closes a tool on Escape, then leaves on the next", async () => {
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "What if" }));
    expect(screen.getByTestId("graph-mode-whatif-card")).toBeTruthy();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByTestId("graph-mode-whatif-card")).toBeNull();
    expect(push).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: "Escape" });
    // No dashboard behind it, so Exit's own link is followed, after the fade.
    await waitFor(() => expect(push).toHaveBeenCalledWith("/dashboard"));
    expect(takeExitFocus()).toBe(true);
  });

  it("lets the search keep its own Escape", async () => {
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "Find a concept" }));
    fireEvent.keyDown(screen.getByTestId("graph-mode-search"), { key: "Escape" });
    expect(screen.queryByTestId("graph-mode-search")).toBeNull();
    await new Promise((r) => setTimeout(r, 400));
    expect(push).not.toHaveBeenCalled();
    expect(back).not.toHaveBeenCalled();
  });

  it("takes focus on arrival, since the shell under it went inert", async () => {
    render(<GraphModeScreen />);
    await opened();
    expect(document.activeElement).toBe(screen.getByTestId("graph-mode-heading"));
  });

  it("finds a concept, pre-filled from the dashboard's search", async () => {
    window.history.replaceState(null, "", "/dashboard/graph?q=Recur");
    render(<GraphModeScreen />);
    await opened();
    expect(screen.getByTestId("graph-mode-search")).toHaveValue("Recur");
    const list = screen.getByRole("listbox", { name: "Matching concepts" });
    expect(within(list).getByRole("option").textContent).toBe("RecursionCS 111 · 0%");
    fireEvent.keyDown(screen.getByTestId("graph-mode-search"), { key: "Enter" });
    expect(within(card()).getByRole("heading", { name: "Recursion" })).toBeTruthy();
  });

  it("shares the dashboard's colour choice", async () => {
    window.localStorage.setItem(GRAPH_COLOR_STORAGE_KEY, "mastery");
    render(<GraphModeScreen />);
    await opened();
    await waitFor(() => expect(document.querySelector("[data-color-mode]")?.getAttribute("data-color-mode")).toBe("mastery"));
    expect(MASTERY_PALETTE.mastered).toBe("#A3B06D");
    expect(circle("a")?.style.fill).toBe("rgb(163, 176, 109)");
    fireEvent.click(screen.getByRole("button", { name: "Course" }));
    expect(window.localStorage.getItem(GRAPH_COLOR_STORAGE_KEY)).toBe("course");
  });

  it("offers the lasso only with multi-concept quizzes on", async () => {
    const first = render(<GraphModeScreen />);
    await opened();
    expect(screen.queryByRole("button", { name: "Circle to quiz" })).toBeNull();
    first.unmount();
    flags = { graph_mode: "on", quiz_multi_concept: "on" };
    render(<GraphModeScreen />);
    await opened();
    fireEvent.click(screen.getByRole("button", { name: "Circle to quiz" }));
    expect(screen.getByTestId("graph-mode-toast").textContent).toBe("Draw a loop around the concepts you want to quiz together");
  });

  it("streams the tutor into Clov's panel, read-only by graph_context", async () => {
    render(<GraphModeScreen />);
    fireEvent.click(await opened());
    fireEvent.change(screen.getByTestId("graph-mode-clov-input"), { target: { value: "Why do loops end?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    const context = { kind: "concept", node_ids: ["b"], target_id: "b" };
    // The first question opens the chat and is answered on that stream.
    await waitFor(() => expect(startClov).toHaveBeenCalledWith("user_1", "Loops", "c1", "Why do loops end?", context, expect.anything()));
    await waitFor(() => expect(screen.getByTestId("graph-mode-clov-live").textContent).toBe("Loops repeat a block."));
    expect(askClov).not.toHaveBeenCalled();
    // The next one is a turn of the same chat, still carrying the context.
    fireEvent.change(screen.getByTestId("graph-mode-clov-input"), { target: { value: "And when exactly?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(askClov).toHaveBeenCalledWith("s1", "user_1", "And when exactly?", context, expect.any(String), expect.anything()));
    await waitFor(() => expect(screen.getByTestId("graph-mode-clov-live").textContent).toBe("A loop ends when its test fails."));
    expect(startClov).toHaveBeenCalledTimes(1);
  });

  it("leaves the tutor out when it is hidden", async () => {
    flags = { graph_mode: "on", hide_tutor: "on" };
    render(<GraphModeScreen />);
    fireEvent.click(await opened());
    expect(screen.queryByTestId("graph-mode-clov-input")).toBeNull();
    expect(screen.queryByRole("button", { name: "Review Loops" })).toBeNull();
  });

  it("draws the dashboard's last graph, with no status, while its own read runs", async () => {
    let finish: (v: unknown) => void = () => {};
    vi.mocked(getGraphMap).mockImplementationOnce(() => new Promise((r) => { finish = r; }) as never);
    rememberGraph({
      semester: "",
      nodes: [
        { id: "root", name: "Intro CS", subject: "Intro CS", color: "#60842c", course_id: "c1", is_subject_root: true, mastery_tier: "unexplored", mastery_score: 0 },
        { id: "b", name: "Loops", subject: "Intro CS", color: "#60842c", course_id: "c1", mastery_tier: "learning", mastery_score: 0.5 },
      ],
      edges: [],
    });
    render(<GraphModeScreen />);
    expect(await screen.findByTestId("graph-mode-pending")).toBeTruthy();
    expect(circle("b")).toBeTruthy();
    expect(screen.queryByTestId("graph-mode-status-tile")).toBeNull();
    expect(screen.queryByRole("region", { name: "Ready now" })).toBeNull();
    expect(screen.getByTestId("graph-mode-exit")).toBeTruthy();
    finish(MAP());
    await waitFor(() => expect(screen.queryByTestId("graph-mode-pending")).toBeNull());
    expect(screen.getByRole("region", { name: "Ready now" })).toBeTruthy();
  });
});
