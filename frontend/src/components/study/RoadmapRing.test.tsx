// @vitest-environment jsdom
import React from "react";
import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { RoadmapFold, RoadmapRing } from "./RoadmapParts";
import { TC } from "./studyModel";

const circles = (st: "new" | "progress" | "mastered", dim = false) => {
  const svg = render(<RoadmapRing concept={{ st, m: st === "new" ? 0 : 50 }} dim={dim} />).container;
  const [track, arc, core] = Array.from(svg.querySelectorAll("circle"));
  return { track: track.getAttribute("stroke"), arc: arc.getAttribute("stroke"), core: core.getAttribute("fill"), box: svg.firstElementChild as HTMLElement };
};

// A concept not started has no arc, so its track is the whole mark, in its
// status colour (--state-neutral clears 3:1 since the owner's 2026-12-06
// call). A started one keeps the soft track under its arc.
describe("RoadmapRing's track", () => {
  it("is the status colour for a concept not started", () => {
    expect(circles("new").track).toBe(TC.new);
  });

  it("is the soft track under a started concept's arc", () => {
    expect(circles("progress").track).toBe("var(--bg-soft)");
  });
});

// A dimmed tile's ring keeps its shape in --ink-400 instead of fading
// (owner, 2026-12-06: no opacity on status marks).
describe("RoadmapRing dimmed", () => {
  it("draws arc and core in --ink-400, with no opacity", () => {
    const ring = circles("progress", true);
    expect(ring.arc).toBe("var(--ink-400)");
    expect(ring.core).toBe("var(--ink-400)");
    expect(ring.box.className).not.toMatch(/faded/);
    expect(ring.box.style.opacity).toBe("");
  });

  it("keeps the status colours when not dimmed", () => {
    expect(circles("mastered").arc).toBe(TC.mastered);
    expect(circles("progress").core).toBe(TC.progress);
  });

  it("draws a dimmed concept not started as the same --ink-400 track", () => {
    expect(circles("new", true).track).toBe("var(--ink-400)");
  });
});

// The plan sidebar draws the ring without its tick (owner, 2026-12-06): its
// rows say "Done" in words. The hub's ring keeps it.
describe("RoadmapRing's tick", () => {
  it("rides a mastered ring by default, and is left out with check={false}", () => {
    const withTick = render(<RoadmapRing concept={{ st: "mastered", m: 90 }} />).container;
    expect(withTick.querySelectorAll("svg")).toHaveLength(2); // the ring and the tick
    const without = render(<RoadmapRing concept={{ st: "mastered", m: 90 }} check={false} />).container;
    expect(without.querySelectorAll("svg")).toHaveLength(1);
  });
});

describe("RoadmapRing small", () => {
  it("draws the same ring at 18px for a one-line row", () => {
    const box = render(<RoadmapRing concept={{ st: "progress", m: 50 }} small />).container;
    const svg = box.querySelector("svg")!;
    expect(svg.getAttribute("width")).toBe("18");
    expect(svg.getAttribute("viewBox")).toBe("0 0 28 28");
    expect(box.firstElementChild!.className).toContain("size-4.5");
  });
});

// The concept list's fold names what it hides: "mastered" only when every
// folded concept is.
describe("RoadmapFold's label", () => {
  const label = (sts: ("new" | "review" | "mastered")[], open = false) => {
    const hidden = sts.map((st, i) => ({ id: `c${i}`, st }));
    const box = render(<RoadmapFold column={{ key: "k" }} hidden={hidden} open={open} onToggle={() => {}} />).container;
    return box.querySelector("button")!.textContent!.trim(); // the chevron icon adds whitespace
  };

  it("says \"N more mastered\" when every folded concept is mastered", () => {
    expect(label(["mastered", "mastered"])).toBe("2 more mastered");
  });

  it("says \"N more\" when any folded concept is not", () => {
    expect(label(["mastered", "new", "review"])).toBe("3 more");
  });

  it("says \"Show Less\" while open", () => {
    expect(label(["new"], true)).toBe("Show Less");
  });
});
