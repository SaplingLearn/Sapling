// @vitest-environment jsdom
/**
 * `bleed`: the graph draws (and takes the pointer) past its box, so nothing
 * is cut off at an invisible edge, while its layout, fit and zoom stay those
 * of `width` × `height`. The dashboard stage uses it to reach every edge.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import React from "react";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { KnowledgeGraph2D } from "./KnowledgeGraph2D";

afterEach(cleanup);

const NODES: GraphNode[] = [
  { id: "a", name: "Limits", subject: "Math", color: "#7a874f", mastery_tier: "learning", mastery_score: 0.4, course_id: "c1" },
  { id: "b", name: "Derivatives", subject: "Math", color: "#7a874f", mastery_tier: "struggling", mastery_score: 0.2, course_id: "c1" },
];
const EDGES: GraphEdge[] = [{ source: "a", target: "b", strength: 0.6 }];
const BLEED = { top: 10, right: 30, bottom: 20, left: 40 };

const svgOf = (c: HTMLElement) => c.querySelector('svg[aria-label="Knowledge graph"]') as SVGSVGElement;
const viewTransform = (c: HTMLElement) =>
  Array.from(c.querySelectorAll("g"))
    .map((g) => g.getAttribute("transform") ?? "")
    .find((t) => t.includes("scale("));
const nodeSpots = (c: HTMLElement) =>
  Array.from(c.querySelectorAll('[data-testid="graph-node"]')).map((g) => g.getAttribute("transform"));

describe("KnowledgeGraph2D — bleed", () => {
  it("grows the svg by the bleed and starts its viewBox before 0, so the graph stays where it was", () => {
    const plain = render(<KnowledgeGraph2D nodes={NODES} edges={EDGES} width={400} height={300} />).container;
    const spotsPlain = nodeSpots(plain);
    const viewPlain = viewTransform(plain);
    cleanup();

    const { container } = render(<KnowledgeGraph2D nodes={NODES} edges={EDGES} width={400} height={300} bleed={BLEED} />);
    const svg = svgOf(container);
    expect(svg.getAttribute("width")).toBe("470");
    expect(svg.getAttribute("height")).toBe("330");
    expect(svg.getAttribute("viewBox")).toBe("-40 -10 470 330");
    // The box is pulled up and left by the bleed, so its graph area sits on the old one.
    expect(svg.parentElement).toHaveStyle({ left: "-40px", top: "-10px", width: "470px", height: "330px" });
    // Same layout, same view.
    expect(nodeSpots(container)).toEqual(spotsPlain);
    expect(viewTransform(container)).toBe(viewPlain);
  });

  it("zooms about the point under the pointer, measured from the graph's box, not the svg's edge", () => {
    const plain = render(<KnowledgeGraph2D nodes={NODES} edges={EDGES} width={400} height={300} />).container;
    // jsdom puts every box at 0,0: the pointer at (100, 50) of the graph.
    fireEvent.wheel(svgOf(plain), { clientX: 100, clientY: 50, deltaY: -100 });
    const zoomedPlain = viewTransform(plain);
    cleanup();

    const { container } = render(<KnowledgeGraph2D nodes={NODES} edges={EDGES} width={400} height={300} bleed={BLEED} />);
    // The same graph point is the bleed further in from the svg's corner.
    fireEvent.wheel(svgOf(container), { clientX: 140, clientY: 60, deltaY: -100 });
    expect(viewTransform(container)).toBe(zoomedPlain);
  });

  it("pans as far as the bleed: past the graph's box, not stopped at its edge", () => {
    const panFarUp = (c: HTMLElement) => {
      const svg = svgOf(c);
      // jsdom has no pointer capture.
      Object.assign(svg, { setPointerCapture: () => {}, releasePointerCapture: () => {}, hasPointerCapture: () => true });
      fireEvent.pointerDown(svg, { pointerId: 1, button: 0, clientX: 200, clientY: 150 });
      fireEvent.pointerMove(svg, { pointerId: 1, buttons: 1, clientX: 200, clientY: -2000 });
      fireEvent.pointerUp(svg, { pointerId: 1, clientX: 200, clientY: -2000 });
      const m = /translate\(([-\d.e]+), ([-\d.e]+)\)/.exec(viewTransform(c) ?? "")!;
      return Number(m[2]);
    };
    const tyPlain = panFarUp(render(<KnowledgeGraph2D nodes={NODES} edges={EDGES} width={400} height={300} />).container);
    cleanup();
    const bleed = { ...BLEED, top: 100 };
    const tyBled = panFarUp(render(<KnowledgeGraph2D nodes={NODES} edges={EDGES} width={400} height={300} bleed={bleed} />).container);
    // Both stop where the nodes meet the top of what is drawn: 100px higher with the bleed.
    expect(tyPlain).toBeLessThan(0);
    expect(tyBled).toBeCloseTo(tyPlain - 100, 4);
  });
});
