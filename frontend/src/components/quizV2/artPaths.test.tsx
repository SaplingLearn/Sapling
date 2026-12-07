// @vitest-environment jsdom
/**
 * The design's icon artwork, and the component that paints it (handoff §4.4).
 *
 * `artPaths.ts` is generated from the design reference, so most of what can
 * go wrong with it is quiet: an icon missing from the set, a file edited by
 * hand and no longer what the design draws, an outline icon filled in. Each
 * of those shows up on screen as a blank or a blob and nowhere else, which
 * is how the first version shipped with three icons out of 29.
 */
import { existsSync, readFileSync } from "node:fs";

import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { ICONS, OUT, render as renderArtPaths } from "../../../scripts/gen-quiz-v2-art.mjs";

import { ART, ART_NAMES, ART_STROKE, ART_VIEW_BOX, type ArtName } from "./artPaths";
import { QuizArt } from "./kit";

afterEach(() => cleanup());

/** Handoff §4.4's list, in its order of mention. `nofitication` is its own
 *  spelling ("sic, keep the name"). */
const HANDOFF_NAMES = [
  "achievements", "bulb", "calendar", "check",
  "chevron-down", "chevron-left", "chevron-right", "chevron-up",
  "clock", "clover", "cross", "error", "file", "home", "leaf", "library",
  "lock", "mic", "minus", "nofitication", "plus", "search", "send",
  "setting", "social", "stop", "study", "target", "trees",
];

/** The five the design draws as outlines, not solid artwork. */
const OUTLINES: ArtName[] = ["clock", "lock", "mic", "stop", "target"];

describe("the generated set", () => {
  it("holds all 29 of the design's icons", () => {
    expect(HANDOFF_NAMES).toHaveLength(29);
    expect([...ART_NAMES].sort()).toEqual([...HANDOFF_NAMES].sort());
    expect(Object.keys(ART).sort()).toEqual([...HANDOFF_NAMES].sort());
  });

  it("gives every icon something to draw", () => {
    for (const name of ART_NAMES) {
      const art = ART[name];
      const shapes = art.d.length + (art.circles?.length ?? 0) + (art.rects?.length ?? 0);
      expect(shapes, name).toBeGreaterThan(0);
      for (const d of art.d) expect(d, name).toMatch(/^M/);
    }
  });

  it("knows which icons are outlines", () => {
    // Filled, an outline icon is a solid disc or square: `stop` would still
    // look plausible, `clock` and `target` would not.
    const outlines = ART_NAMES.filter((name) => ART[name].paint === "stroke");
    expect(outlines).toEqual(OUTLINES);
    // Only the outlines use circles and rects; solid artwork is paths alone.
    for (const name of ART_NAMES) {
      if (ART[name].paint === "fill") {
        expect(ART[name].circles, name).toBeUndefined();
        expect(ART[name].rects, name).toBeUndefined();
      }
    }
  });

  it("carries no colour of its own", () => {
    // The tone is the caller's text colour. A hex here would be one of the
    // twelve tone folders coming back in through the data.
    expect(JSON.stringify(ART)).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|currentColor/i);
  });

  // The reference is design source kept in the repo, not something the app
  // needs to run. If it is ever moved out, the file can no longer be checked
  // against it and this has nothing to compare.
  it.skipIf(!existsSync(ICONS))("is what the script generates from the design reference", () => {
    // A hand edit, or a change to the reference with no re-run, fails here.
    // Fix: `cd frontend && node scripts/gen-quiz-v2-art.mjs`.
    expect(readFileSync(OUT, "utf8")).toBe(renderArtPaths());
  });
});

describe("QuizArt", () => {
  it("fills solid artwork with the caller's text colour", () => {
    const { container } = render(<QuizArt name="bulb" className="text-info" />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("fill", "currentColor");
    expect(svg).not.toHaveAttribute("stroke");
    expect(svg).toHaveClass("text-info");
    expect(svg.querySelectorAll("path")).toHaveLength(ART.bulb.d.length);
  });

  it("strokes an outline icon and leaves it unfilled", () => {
    const { container } = render(<QuizArt name="clock" />);
    const svg = container.querySelector("svg")!;
    expect(svg).toHaveAttribute("fill", "none");
    expect(svg).toHaveAttribute("stroke", "currentColor");
    expect(svg).toHaveAttribute("stroke-width", String(ART_STROKE.width));
    expect(svg).toHaveAttribute("stroke-linecap", ART_STROKE.linecap);
    expect(svg).toHaveAttribute("stroke-linejoin", ART_STROKE.linejoin);
    expect(svg.querySelectorAll("circle")).toHaveLength(1);
    expect(svg.querySelectorAll("path")).toHaveLength(1);
  });

  it("draws the source's circles and rects as they are", () => {
    const target = render(<QuizArt name="target" />).container;
    expect([...target.querySelectorAll("circle")].map((c) => c.getAttribute("r"))).toEqual(["9.5", "5.5", "1.5"]);
    const stop = render(<QuizArt name="stop" />).container.querySelector("rect")!;
    expect(stop).toHaveAttribute("width", "12");
    expect(stop).toHaveAttribute("rx", "2");
  });

  it("uses an icon's own box where the design drew outside 24x24", () => {
    // `clover` is drawn on 25x25. In a 24x24 box it loses its right and
    // bottom edge, which reads as a rendering bug, not a wrong number.
    expect(render(<QuizArt name="clover" />).container.querySelector("svg")).toHaveAttribute("viewBox", "0 0 25 25");
    expect(render(<QuizArt name="check" />).container.querySelector("svg")).toHaveAttribute("viewBox", ART_VIEW_BOX);
  });

  it("renders every icon at the size it is given", () => {
    for (const name of ART_NAMES) {
      const { container, unmount } = render(<QuizArt name={name} size={20} />);
      const svg = container.querySelector("svg")!;
      expect(svg, name).toHaveAttribute("width", "20");
      expect(svg, name).toHaveAttribute("aria-hidden", "true");
      expect(svg.children.length, name).toBeGreaterThan(0);
      unmount();
    }
  });
});
