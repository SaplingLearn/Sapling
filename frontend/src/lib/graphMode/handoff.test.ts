// @vitest-environment jsdom
/**
 * The hand-off records the dashboard graph's own frame (pan, zoom, node
 * places in its own units) at the click, and Exit hands it back to the
 * dashboard only after a morph, and only while that hand-back is fresh.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { arriveOnDashboard, handBack, readHandOff, returnFrame } from "./handoff";

const SVG = "http://www.w3.org/2000/svg";

function stage(): HTMLElement {
  const root = document.createElement("div");
  root.dataset.testid = "dashboard-stage";
  const lane = document.createElement("div");
  lane.dataset.testid = "dashboard-stage-graph";
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("width", "640");
  svg.setAttribute("height", "480");
  const world = document.createElementNS(SVG, "g");
  world.setAttribute("transform", "translate(30, -12) scale(0.75)");
  for (const [id, x, y] of [["a", 100, 50], ["b", -20, 75.5]] as const) {
    const g = document.createElementNS(SVG, "g");
    g.setAttribute("data-testid", "graph-node");
    g.setAttribute("data-node-id", id);
    g.setAttribute("transform", `translate(${x}, ${y})`);
    world.appendChild(g);
  }
  svg.appendChild(world);
  lane.appendChild(svg);
  root.appendChild(lane);
  document.body.appendChild(root);
  return root;
}

afterEach(() => {
  // Whatever a case handed back is taken, so none leaks into the next.
  arriveOnDashboard(document.createElement("div"));
  document.body.innerHTML = "";
  vi.useRealTimers();
});

const STATE = { semester: "", node: null, q: "", colorMode: "course" };

describe("the dashboard graph's frame", () => {
  it("is read at the click in the graph's own units", () => {
    const h = readHandOff(stage(), STATE)!;
    expect(h.frame.size).toEqual({ width: 640, height: 480 });
    expect(h.frame.view).toEqual({ tx: 30, ty: -12, scale: 0.75 });
    expect([...h.frame.places]).toEqual([["a", { x: 100, y: 50 }], ["b", { x: -20, y: 75.5 }]]);
  });

  it("is handed back after a morph, until the dashboard arrives", () => {
    const h = readHandOff(stage(), STATE)!;
    expect(returnFrame()).toBeNull();
    handBack("morph", h);
    expect(returnFrame()).toBe(h.frame);
    arriveOnDashboard(document.createElement("div"));
    expect(returnFrame()).toBeNull();
  });

  it("is not handed back by a fade, nor once the hand-back is stale", () => {
    const h = readHandOff(stage(), STATE)!;
    handBack("fade", h);
    expect(returnFrame()).toBeNull();
    const now = vi.spyOn(performance, "now");
    handBack("morph", h);
    now.mockReturnValue(performance.now() + 60_000);
    expect(returnFrame()).toBeNull();
    now.mockRestore();
  });
});
