import { describe, expect, it } from "vitest";
import { frameK, project, unproject } from "./camera";
import {
  CARDS_EASE, CARDS_FADE_MS, CARDS_SLIDE_MS, CARDS_SLIDE_PX, EXIT_AT, PAGE_CHANGE_MS, PLAIN_FADE_MS, REDUCED_FADE_MS,
  chooseMode, crossfade, fadeMs, fromGraphUnits, graphModeness, holdLink, lerpPt, linkEnds, linkNodes, parseView,
  radiusAt, sameWindow, shouldChangePage, stepProgress, stepSize, toGraphUnits,
} from "./transition";

describe("the transition's numbers (build spec, The transition)", () => {
  it("are the prototype's", () => {
    expect([CARDS_FADE_MS, CARDS_SLIDE_MS, CARDS_SLIDE_PX, CARDS_EASE]).toEqual([350, 450, 28, "cubic-bezier(.4,0,1,1)"]);
    expect([PAGE_CHANGE_MS, EXIT_AT, PLAIN_FADE_MS, REDUCED_FADE_MS]).toEqual([350, 0.98, 250, 150]);
  });
});

describe("stepProgress", () => {
  it("eases by 1 − .92^k a frame", () => {
    expect(stepProgress(0, 1)).toBeCloseTo(0.08, 10);
    expect(stepProgress(0.5, 1)).toBeCloseTo(0.54, 10);
    expect(stepProgress(0.3, 0)).toBe(0.3);
  });

  it("is about 95% of the way after 0.6s at 60fps, and the same at 30fps", () => {
    let at60 = 0;
    for (let i = 0; i < 36; i++) at60 = stepProgress(at60, frameK(1 / 60));
    let at30 = 0;
    for (let i = 0; i < 18; i++) at30 = stepProgress(at30, frameK(1 / 30));
    expect(at60).toBeGreaterThan(0.94);
    expect(at60).toBeLessThan(0.96);
    expect(at30).toBeCloseTo(at60, 10);
  });

  it("never passes 1", () => {
    let p = 0;
    for (let i = 0; i < 600; i++) p = stepProgress(p, 3);
    expect(p).toBeLessThanOrEqual(1);
    expect(p).toBeGreaterThan(0.999);
  });
});

describe("stepSize", () => {
  it("moves 5% of what is left per frame, and all of it in one long frame", () => {
    expect(stepSize(0, 1)).toBeCloseTo(0.05, 10);
    expect(stepSize(0.5, 2)).toBeCloseTo(0.55, 10);
    expect(stepSize(0.2, 40)).toBe(1);
    expect(stepSize(0.2, 0)).toBe(0.2);
  });
});

describe("blending the two looks", () => {
  it("going in shows the run, coming back what is left of it", () => {
    expect(graphModeness("in", 0.25)).toBe(0.25);
    expect(graphModeness("out", 0.25)).toBe(0.75);
  });

  it("one look fades out exactly as the other fades in", () => {
    expect(crossfade(0)).toEqual({ dash: 1, gm: 0 });
    expect(crossfade(1)).toEqual({ dash: 0, gm: 1 });
    const mid = crossfade(0.3);
    expect(mid.dash + mid.gm).toBeCloseTo(1, 10);
    expect(crossfade(1.4).gm).toBe(1);
    expect(crossfade(-1).gm).toBe(0);
  });

  it("a place is the dashboard's at 0 and Graph Mode's at 1", () => {
    const a = { x: 10, y: 20 };
    const b = { x: 110, y: -80 };
    expect(lerpPt(a, b, 0)).toEqual(a);
    expect(lerpPt(a, b, 1)).toEqual(b);
    expect(lerpPt(a, b, 0.5)).toEqual({ x: 60, y: -30 });
  });

  it("a radius is the dashboard's until the size ease moves it", () => {
    expect(radiusAt(12, 4, 0)).toBe(12);
    expect(radiusAt(12, 4, 1)).toBe(4);
    expect(radiusAt(12, 4, 0.5)).toBe(8);
    expect(radiusAt(12, 4, 2)).toBe(4);
  });
});

describe("when the page changes", () => {
  it("going in: 0.35s after the click", () => {
    expect(shouldChangePage("in", 349, 0)).toBe(false);
    expect(shouldChangePage("in", 350, 0)).toBe(true);
  });

  it("coming back: once the run is past 98%", () => {
    expect(shouldChangePage("out", 9999, 0.98)).toBe(false);
    expect(shouldChangePage("out", 0, 0.981)).toBe(true);
  });
});

describe("chooseMode", () => {
  it("morphs only with a hand-off, in the same window, with motion allowed", () => {
    expect(chooseMode({ handOff: true, windowChanged: false, reduced: false })).toBe("morph");
    expect(chooseMode({ handOff: false, windowChanged: false, reduced: false })).toBe("fade");
    expect(chooseMode({ handOff: true, windowChanged: true, reduced: false })).toBe("fade");
    expect(chooseMode({ handOff: true, windowChanged: false, reduced: true })).toBe("reduced");
  });

  it("a plain fade is .25s, reduced motion's .15s", () => {
    expect(fadeMs("fade")).toBe(250);
    expect(fadeMs("reduced")).toBe(150);
  });

  it("a window is the same within a pixel", () => {
    expect(sameWindow({ w: 1440, h: 900 }, { w: 1440.4, h: 900 })).toBe(true);
    expect(sameWindow({ w: 1440, h: 900 }, { w: 1441, h: 900 })).toBe(false);
  });
});

describe("the dashboard drawing's own units", () => {
  it("reads its pan and zoom off the transform", () => {
    expect(parseView("translate(120.5, -30) scale(0.55)")).toEqual({ tx: 120.5, ty: -30, scale: 0.55 });
    expect(parseView("translate(12 8)")).toEqual({ tx: 12, ty: 8, scale: 1 });
    expect(parseView(null)).toEqual({ tx: 0, ty: 0, scale: 1 });
    expect(parseView("translate(1,2) scale(0)").scale).toBe(1);
  });

  it("goes to the window and back without moving", () => {
    const svg = { left: 64, top: 110 };
    const view = { tx: 240, ty: 80, scale: 0.55 };
    const p = { x: 310.25, y: -42.5 };
    const back = toGraphUnits(fromGraphUnits(p, svg, view), svg, view);
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
    expect(fromGraphUnits({ x: 0, y: 0 }, svg, view)).toEqual({ x: 304, y: 190 });
  });
});

describe("a link between two travelling nodes", () => {
  const a = { x: 0, y: 0 };
  const b = { x: 100, y: 0 };
  const hold = holdLink("a", "b", a, b, { x: 10, y: 0 }, { x: 92, y: 0 });

  it("is exactly as drawn when nothing has moved", () => {
    const [e1, e2] = linkEnds(hold, a, b);
    expect(e1.x).toBeCloseTo(10, 9);
    expect(e1.y).toBeCloseTo(0, 9);
    expect(e2.x).toBeCloseTo(92, 9);
    expect(e2.y).toBeCloseTo(0, 9);
  });

  it("turns with its nodes and keeps to their rims", () => {
    const [e1, e2] = linkEnds(hold, { x: 50, y: 50 }, { x: 50, y: 250 });
    expect(e1.x).toBeCloseTo(50, 9);
    expect(e1.y).toBeCloseTo(60, 9);
    expect(e2.x).toBeCloseTo(50, 9);
    expect(e2.y).toBeCloseTo(242, 9);
  });

  it("follows each node's size", () => {
    const [e1, e2] = linkEnds(hold, a, b, 0.5, 2);
    expect(e1.x).toBeCloseTo(5, 9);
    expect(e2.x).toBeCloseTo(84, 9);
  });
});

describe("linkNodes", () => {
  const nodes = [
    { id: "a", x: 0, y: 0, r: 10 },
    { id: "b", x: 100, y: 0, r: 8 },
    { id: "c", x: 0, y: 100, r: 10 },
    { id: "d", x: 104, y: 6, r: 8 },
  ];

  it("finds the two nodes a rim-to-rim line runs between", () => {
    expect(linkNodes({ x: 10, y: 0 }, { x: 92, y: 0 }, nodes)).toEqual(["a", "b"]);
    expect(linkNodes({ x: 0, y: 90 }, { x: 0, y: 10 }, nodes)).toEqual(["c", "a"]);
  });

  it("tells two close neighbours apart by the line's direction", () => {
    const len = Math.hypot(104, 6);
    const end1 = { x: (104 / len) * 10, y: (6 / len) * 10 };
    const end2 = { x: 104 - (104 / len) * 8, y: 6 - (6 / len) * 8 };
    expect(linkNodes(end1, end2, nodes)).toEqual(["a", "d"]);
  });

  it("gives up with fewer than two nodes", () => {
    expect(linkNodes({ x: 0, y: 0 }, { x: 1, y: 1 }, nodes.slice(0, 1))).toBeNull();
  });
});

describe("unproject", () => {
  it("undoes the plane's tilt to well under a pixel", () => {
    for (const v of [{ rx: 9, ry: 0 }, { rx: 11.5, ry: -3.5 }, { rx: 0, ry: 0 }, { rx: 6.5, ry: 3.5 }]) {
      for (const p of [{ x: 100, y: 80 }, { x: 720, y: 450 }, { x: 1380, y: 860 }, { x: -200, y: 1100 }]) {
        const back = project(unproject(p, v), v);
        expect(Math.hypot(back.x - p.x, back.y - p.y)).toBeLessThan(0.01);
      }
    }
  });
});
