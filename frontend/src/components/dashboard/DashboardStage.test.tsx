// @vitest-environment jsdom
import React from "react";
import { createPortal } from "react-dom";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, within, act } from "@testing-library/react";

// The graph itself is d3 and SVG; here only what it is handed matters: where
// it puts its zoom controls, and a drawn node per node that hovers and clicks.
type StubProps = {
  zoomControlsSlot?: HTMLElement | null; colorMode?: string; bleed?: object; tooltip?: boolean;
  nodes: GraphNode[]; onNodeClick?: (n: GraphNode) => void; onNodeHover?: (n: GraphNode | null) => void;
  openOn?: { view: { scale: number } } | null;
};
vi.mock("../graph/KnowledgeGraph", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../graph/KnowledgeGraph")>()),
  KnowledgeGraph: (p: StubProps) => (
    <>
      <div
        data-testid="graph-stub" data-color-mode={p.colorMode} data-bleed={JSON.stringify(p.bleed)} data-tooltip={String(p.tooltip)}
        data-open-on={p.openOn ? String(p.openOn.view.scale) : ""}
      />
      {p.nodes.map((n) => (
        <svg key={n.id}>
          <g
            data-testid="graph-node"
            data-node-id={n.id}
            onMouseEnter={() => p.onNodeHover?.(n)}
            onMouseLeave={() => p.onNodeHover?.(null)}
            onClick={() => p.onNodeClick?.(n)}
          >
            <circle data-testid="graph-node-circle" r={8} />
          </g>
        </svg>
      ))}
      {p.zoomControlsSlot ? createPortal(<div data-testid="graph-zoom-controls" />, p.zoomControlsSlot) : null}
    </>
  ),
}));
vi.mock("@/lib/api", () => ({
  addGraphNode: vi.fn(), deleteGraphNode: vi.fn(), getSessions: vi.fn(async () => ({ sessions: [] })),
}));
vi.mock("@/lib/quiz/api", () => ({ listAttempts: vi.fn(async () => ({ attempts: [] })) }));
vi.mock("@/lib/quizV2/api", () => ({ fetchQuizV2History: vi.fn(async () => ({ sessions: [] })) }));
vi.mock("../Icon", () => ({ Icon: () => null }));
const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
let flags: Record<string, string> = {};
vi.mock("@/context/FlagsContext", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/context/FlagsContext")>()),
  useFlag: (k: string) => flags[k] ?? "off",
}));
vi.mock("../ToastProvider", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

import type { GraphEdge, GraphNode } from "@/lib/data";
import { DashboardStage, PANELS_EXIT_MS, PANELS_STORAGE_KEY, STAGE_BLEED } from "./DashboardStage";
import { PEEK_DELAY_MS } from "./useStageConcepts";
import { GRAPH_COLOR_STORAGE_KEY } from "../graph/KnowledgeGraph";
import { ACTIVE_SEMESTER_STORAGE_KEY } from "@/lib/useActiveSemester";
import { markExitToDashboard, readDashboardOrigin } from "@/lib/graphMode/href";
import { arriveOnDashboard, handBack } from "@/lib/graphMode/handoff";
import type { HandOff } from "@/lib/graph/lastGraph";

const graphModeLink = () => screen.getByTestId("dashboard-graph-mode");
const graphColorMode = () => screen.getByTestId("graph-stub").getAttribute("data-color-mode");
const graphBleed = () => JSON.parse(screen.getByTestId("graph-stub").getAttribute("data-bleed") ?? "null");

const focus = {
  keyHoverCourse: null, setKeyHoverCourse: vi.fn(), graphHoverCourse: null, setGraphHoverCourse: vi.fn(),
  zoomRequest: null, zoomedCourse: null, zoomToCourse: vi.fn(),
};

function renderStage(
  nodes: GraphNode[] = [],
  recording?: React.ComponentProps<typeof DashboardStage>["recording"],
  edges: GraphEdge[] = [],
) {
  render(
    <DashboardStage
      hero={<h1>Good morning, Rich</h1>}
      actions={<button type="button">Start learning</button>}
      suggest={null}
      panels={<div data-testid="today-column">streak, plan, courses</div>}
      nodes={nodes}
      edges={edges}
      highlightId={undefined}
      focus={focus}
      conceptCount={13}
      courseCount={4}
      userId="u1"
      reload={vi.fn()}
      focusNodeId={null}
      recording={recording}
    />,
  );
}

beforeEach(() => {
  window.localStorage.clear();
  flags = {};
  push.mockReset();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** vitest.setup.ts reports reduced motion; these tests want the motion. */
function withMotion() {
  vi.spyOn(window, "matchMedia").mockReturnValue({ matches: false } as MediaQueryList);
  vi.useFakeTimers();
}

describe("DashboardStage", () => {
  it("opens with the panels showing and the graph in its lane beside them", () => {
    renderStage();
    expect(screen.getByRole("heading", { name: "Good morning, Rich" })).toBeInTheDocument();
    expect(screen.getByText("13 concepts across 4 courses")).toBeInTheDocument();
    // The board's own tier key, under the label: how solid a node is per tier.
    const tiers = screen.getByTestId("dashboard-stage-tiers");
    expect([...tiers.querySelectorAll("[data-tier]")].map((el) => el.textContent)).toEqual([
      "Mastered", "Learning", "Struggling", "Unexplored",
    ]);
    expect(within(screen.getByTestId("dashboard-stage-panels")).getByTestId("today-column")).toBeInTheDocument();
    const toggle = screen.getByTestId("dashboard-panels-toggle");
    expect(toggle).toHaveAccessibleName("Hide panels");
    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("dashboard-stage-graph")).not.toHaveAttribute("data-centered");
    // Opening with the cards showing plays no entrance.
    expect(screen.getByTestId("dashboard-stage-panels").className).not.toContain("starting:");
  });

  it("one button hides all the panels and the graph glides to the centre; again brings them back", () => {
    withMotion();
    renderStage();
    const toggle = screen.getByTestId("dashboard-panels-toggle");
    fireEvent.click(toggle);
    // The cards fade and slide out first, out of reach, then leave the page.
    const leaving = screen.getByTestId("dashboard-stage-panels");
    expect(leaving).toHaveAttribute("data-state", "closing");
    expect(leaving).toHaveAttribute("inert");
    expect(leaving.className).toContain("opacity-0");
    act(() => vi.advanceTimersByTime(PANELS_EXIT_MS));
    expect(screen.queryByTestId("dashboard-stage-panels")).toBeNull();
    expect(toggle).toHaveAccessibleName("Show panels");
    expect(toggle).toHaveAttribute("aria-pressed", "false");
    const lane = screen.getByTestId("dashboard-stage-graph");
    expect(lane).toHaveAttribute("data-centered");
    // Half the cards' column (408px): a translate, so the graph is not laid
    // out again, and the transition names that property (Tailwind v4).
    expect(lane.className).toContain("translate-x-51");
    expect(lane.className).toContain("[transition:translate_");
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBe("hidden");

    fireEvent.click(toggle);
    const back = screen.getByTestId("dashboard-stage-panels");
    expect(back).toHaveAttribute("data-state", "open");
    expect(back.className).toContain("starting:opacity-0");
    expect(lane).not.toHaveAttribute("data-centered");
    expect(window.localStorage.getItem(PANELS_STORAGE_KEY)).toBe("shown");
  });

  it("with reduced motion the cards leave at once", () => {
    renderStage();
    fireEvent.click(screen.getByTestId("dashboard-panels-toggle"));
    expect(screen.queryByTestId("dashboard-stage-panels")).toBeNull();
  });

  it("the key is the mastery-colours switch, shared with every graph", () => {
    renderStage();
    const key = screen.getByTestId("dashboard-stage-key");
    expect(key).toHaveAccessibleName("Mastery colors");
    expect(key).toHaveAttribute("aria-pressed", "false");
    expect(graphColorMode()).toBe("course");
    fireEvent.click(key);
    expect(key).toHaveAttribute("aria-pressed", "true");
    expect(graphColorMode()).toBe("mastery");
    expect(window.localStorage.getItem(GRAPH_COLOR_STORAGE_KEY)).toBe("mastery");
    fireEvent.click(key);
    expect(graphColorMode()).toBe("course");
  });

  it("the graph draws to every edge of the stage, and the text over it sits on frosted glass", () => {
    renderStage();
    expect(graphBleed()).toEqual(STAGE_BLEED);
    // An oval of blur per line, under all its text, each built of three
    // layers whose blur grows toward the words.
    for (const el of [screen.getByTestId("dashboard-stage-hero"), screen.getByRole("region", { name: "Your knowledge graph" })]) {
      const ovals = el.querySelectorAll("[data-frost]");
      expect(ovals).toHaveLength(2);
      for (const oval of ovals) {
        expect(oval.className).toContain("-z-10");
        const blurs = [...oval.children].map((layer) => /backdrop-blur-\[(\d+)px\]/.exec(layer.className)?.[1]).map(Number);
        expect(blurs).toEqual([3, 7, 14]);
      }
    }
  });

  it("a recording of the stage has no frosted glass (its leaning frame would draw each blur as a box)", () => {
    renderStage([], { history: { attempts: [], quizSessions: [], sessions: [], ensure: () => {} }, cardContainer: null });
    expect(screen.getByTestId("dashboard-stage-hero")).toHaveTextContent("Good morning, Rich");
    expect(document.querySelectorAll("[data-frost]")).toHaveLength(0);
  });

  it("remembers hidden panels on this device", () => {
    window.localStorage.setItem(PANELS_STORAGE_KEY, "hidden");
    renderStage();
    expect(screen.queryByTestId("dashboard-stage-panels")).toBeNull();
    expect(screen.getByTestId("dashboard-stage-graph")).toHaveAttribute("data-centered");
  });

  it("a hide then a show before the cards have left keeps them in the page", () => {
    withMotion();
    renderStage();
    const toggle = screen.getByTestId("dashboard-panels-toggle");
    fireEvent.click(toggle);
    fireEvent.click(toggle);
    act(() => vi.advanceTimersByTime(PANELS_EXIT_MS * 2));
    expect(screen.getByTestId("dashboard-stage-panels")).toHaveAttribute("data-state", "open");
  });

  it("puts the panels button and the graph's zoom controls in one bar, the button first, no fullscreen", () => {
    renderStage();
    const bar = screen.getByTestId("dashboard-stage-bar");
    const toggle = within(bar).getByTestId("dashboard-panels-toggle");
    const zoom = within(bar).getByTestId("graph-zoom-controls");
    expect(toggle.compareDocumentPosition(zoom) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByTestId("dashboard-stage-fullscreen")).toBeNull();
  });
  it("with graph_mode on, the bar's Graph Mode link sits on one line: icon then label", () => {
    flags = { graph_mode: "on" };
    renderStage();
    const link = within(screen.getByTestId("dashboard-stage-bar")).getByTestId("dashboard-graph-mode");
    expect(link.getAttribute("href")).toBe("/dashboard/graph");
    expect(link).toHaveTwStyle({ display: "inline-flex", alignItems: "center", width: "auto" });
  });
  it("shows no Graph Mode link with the flag off", () => {
    renderStage();
    expect(screen.queryByTestId("dashboard-graph-mode")).toBeNull();
  });
  it("the Graph Mode link carries the open card, the term and the search", () => {
    flags = { graph_mode: "on" };
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "Fall 2025");
    const recursion: GraphNode = {
      id: "a", name: "Recursion", subject: "CS101", color: "#4f6bed", mastery_tier: "learning", mastery_score: 0.4, course_id: "c1",
    };
    renderStage([recursion]);
    // Nothing open and nothing typed: only the term rides along.
    expect(graphModeLink().getAttribute("href")).toBe("/dashboard/graph?semester=Fall+2025");

    fireEvent.click(screen.getByTestId("graph-node"));
    expect(graphModeLink().getAttribute("href")).toBe("/dashboard/graph?node=a&semester=Fall+2025");

    fireEvent.change(screen.getByTestId("stage-search-input"), { target: { value: "rec" } });
    expect(graphModeLink().getAttribute("href")).toBe("/dashboard/graph?node=a&semester=Fall+2025&q=rec");
  });
  it("clicking the Graph Mode link remembers the URL we are leaving, not the one Exit will point at", () => {
    flags = { graph_mode: "on" };
    const recursion: GraphNode = {
      id: "a", name: "Recursion", subject: "CS101", color: "#4f6bed", mastery_tier: "learning", mastery_score: 0.4, course_id: "c1",
    };
    window.history.replaceState(null, "", "/dashboard");
    renderStage([recursion]);
    fireEvent.click(screen.getByTestId("graph-node"));
    fireEvent.click(graphModeLink());
    // The open card is component state, not URL: `router.back()` would land on
    // a bare /dashboard. Storing "/dashboard?node=a" here would make Exit
    // compare equal and go back to a dashboard with no concept open.
    expect(readDashboardOrigin()).toBe("/dashboard");
  });

  it("remembers the query the dashboard really carries, so a deep-linked card can be gone back to", () => {
    flags = { graph_mode: "on" };
    const recursion: GraphNode = {
      id: "a", name: "Recursion", subject: "CS101", color: "#4f6bed", mastery_tier: "learning", mastery_score: 0.4, course_id: "c1",
    };
    window.history.replaceState(null, "", "/dashboard?node=a");
    renderStage([recursion]);
    fireEvent.click(graphModeLink());
    expect(readDashboardOrigin()).toBe("/dashboard?node=a");
  });
  it("a node peeks its card on hover (the graph's own tooltip off), and a click opens that same card", () => {
    vi.useFakeTimers();
    const recursion: GraphNode = {
      id: "a", name: "Recursion", subject: "CS101", color: "#4f6bed", mastery_tier: "learning", mastery_score: 0.4, course_id: "c1",
    };
    renderStage([recursion]);
    expect(screen.getByTestId("graph-stub")).toHaveAttribute("data-tooltip", "false");
    const g = screen.getByTestId("graph-node");
    fireEvent.mouseEnter(g);
    act(() => vi.advanceTimersByTime(PEEK_DELAY_MS));
    const card = screen.getByTestId("stage-concept-card");
    expect(card).toHaveAttribute("data-card-state", "peek");
    fireEvent.click(g);
    expect(screen.getByTestId("stage-concept-card")).toBe(card);
    expect(card).toHaveAttribute("data-card-state", "open");
    fireEvent.mouseLeave(g);
    expect(card).toHaveAttribute("data-card-state", "open");
    fireEvent.click(within(card).getByRole("button", { name: "Close" }));
    expect(screen.queryByTestId("stage-concept-card")).toBeNull();
  });

  describe("the concept card at rest (Graph Mode's facts only with graph_mode on)", () => {
    const base: GraphNode = {
      id: "a", name: "Loops", subject: "CS101", color: "#4f6bed", mastery_tier: "learning", mastery_score: 0.4, course_id: "c1",
    };
    const next: GraphNode = { ...base, id: "b", name: "Recursion" };
    const needs: GraphEdge[] = [{ source: "a", target: "b", relationship_type: "prerequisite" } as GraphEdge];
    const openRecursion = () => {
      fireEvent.click(screen.getAllByTestId("graph-node").find((g) => g.getAttribute("data-node-id") === "b")!);
      return screen.getByTestId("stage-concept-card");
    };

    it("with the flag off draws the server's tier line, no status tile and no Needed first row", () => {
      renderStage([base, next], undefined, needs);
      const card = openRecursion();
      const status = within(card).getByTestId("stage-concept-card-status");
      expect(status.textContent).toMatch(/^Learning · /);
      expect(status.className).toBe("mt-1.5 text-xs text-text-dim");
      expect(within(card).queryByTestId("stage-concept-card-links")).toBeNull();
    });

    it("with the flag on reads the concept as Graph Mode does", () => {
      flags = { graph_mode: "on" };
      renderStage([base, next], undefined, needs);
      const card = openRecursion();
      expect(within(card).getByTestId("stage-concept-card-links").textContent).toBe("Needed first 1");
    });
  });

  it("back from Graph Mode's Exit, focus returns to the Graph Mode link; any other arrival leaves it", () => {
    flags = { graph_mode: "on" };
    renderStage();
    expect(document.activeElement).not.toBe(graphModeLink());
    cleanup();
    markExitToDashboard();
    renderStage();
    expect(document.activeElement).toBe(graphModeLink());
  });

  it("the Graph Mode link's page change is dropped when the dashboard goes first", () => {
    flags = { graph_mode: "on" };
    withMotion();
    renderStage();
    fireEvent.click(graphModeLink());
    cleanup();
    act(() => void vi.advanceTimersByTime(2000));
    expect(push).not.toHaveBeenCalled();

    renderStage();
    fireEvent.click(graphModeLink());
    act(() => void vi.advanceTimersByTime(2000));
    expect(push).toHaveBeenCalledWith("/dashboard/graph");
  });

  it("back from a morph, the graph opens on the frame recorded at the click; any other arrival plans its own", () => {
    const box = { left: 0, top: 0, width: 800, height: 600 };
    const frame = { size: { width: 800, height: 600 }, view: { tx: 12, ty: -4, scale: 0.7 }, places: new Map([["a", { x: 1, y: 2 }]]) };
    const h = {
      at: performance.now(), window: { w: 1024, h: 768 }, semester: "", node: null, q: "", colorMode: "course",
      drawing: document.createElementNS("http://www.w3.org/2000/svg", "svg"), svg: box, stage: box, panel: null,
      view: { tx: 0, ty: 0, scale: 1 }, nodes: new Map(), links: [], frame,
    } as HandOff;
    handBack("morph", h);
    renderStage();
    expect(screen.getByTestId("graph-stub").getAttribute("data-open-on")).toBe("0.7");
    cleanup();

    // A fade carries no frame, and the next visit has none to read.
    handBack("fade", h);
    renderStage();
    expect(screen.getByTestId("graph-stub").getAttribute("data-open-on")).toBe("");
    cleanup();
    renderStage();
    expect(screen.getByTestId("graph-stub").getAttribute("data-open-on")).toBe("");
    // Leave nothing behind for later tests.
    arriveOnDashboard(document.createElement("div"));
  });

  it("a recording shows no Graph Mode link even with the flag on", () => {
    flags = { graph_mode: "on" };
    renderStage([], { history: { attempts: [], sessions: [] } as never, cardContainer: null });
    expect(screen.queryByTestId("dashboard-graph-mode")).toBeNull();
  });

  it("search sits first in the bar", () => {
    renderStage();
    const bar = screen.getByTestId("dashboard-stage-bar");
    const search = within(bar).getByTestId("stage-search-toggle");
    const toggle = within(bar).getByTestId("dashboard-panels-toggle");
    expect(search.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("a course over the cap draws some of its concepts, says there is a limit, and Show all draws the rest", () => {
    const many: GraphNode[] = Array.from({ length: 25 }, (_, i) => ({
      id: `n${i}`, name: `Topic ${i}`, subject: "CS101", color: "#4f6bed", mastery_tier: "learning", mastery_score: 0.4, course_id: "c1",
    }));
    renderStage(many);
    expect(screen.getAllByTestId("graph-node")).toHaveLength(20);
    const note = screen.getByTestId("dashboard-stage-cap");
    expect(note).toHaveTextContent(/Showing 20 of 25 concepts\s*·\s*Show all/);
    fireEvent.click(screen.getByTestId("dashboard-stage-cap-toggle"));
    expect(screen.getAllByTestId("graph-node")).toHaveLength(25);
    expect(note).toHaveTextContent(/Showing all 25 concepts\s*·\s*Show fewer/);
  });

  it("says nothing of a limit for a course under it", () => {
    renderStage();
    expect(screen.queryByTestId("dashboard-stage-cap")).toBeNull();
  });
});

