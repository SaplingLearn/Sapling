// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { paletteFor } from "@/lib/data";
import { plantPlot } from "./chapterLayer";
import { CHAPTERS } from "./flow";
import { COURSE_TRACE, ambientColor, fillNode, mix, nodeRim, rampAt, readGraphInk, tint } from "./graphPaint";
import { uiScale } from "./uiScale";

/** "rgb(r,g,b)" or "#rrggbb" as its three channels. */
function rgb(color: string): number[] {
  const hex = /^#([0-9a-f]{6})$/i.exec(color);
  if (hex) return [0, 2, 4].map(i => parseInt(hex[1].slice(i, i + 2), 16));
  return (/^rgb\((\d+),(\d+),(\d+)\)$/.exec(color) ?? []).slice(1).map(Number);
}

describe("graphPaint", () => {
  it("gives a node the same outline every time, and different nodes different ones", () => {
    expect(nodeRim("chapter:0:1")).toEqual(nodeRim("chapter:0:1"));
    expect(nodeRim("chapter:0:1")).not.toEqual(nodeRim("chapter:0:2"));
  });

  it("keeps an outline close to its circle", () => {
    for (const f of nodeRim("ambient:7")) {
      expect(f).toBeGreaterThan(0.84);
      expect(f).toBeLessThan(1.16);
    }
  });

  it("mixes a colour toward the page as one opaque colour", () => {
    expect(tint("#000000", "#ffffff", 1)).toBe("rgb(0,0,0)");
    expect(tint("#000000", "#ffffff", 0)).toBe("rgb(255,255,255)");
    expect(tint("#7a874f", "#faf8f3", 0.5)).toBe("rgb(186,192,161)");
  });

  it("mixes two colours into a hex that can be mixed again", () => {
    expect(mix("#000000", "#ffffff", 0)).toBe("#000000");
    expect(mix("#000000", "#ffffff", 1)).toBe("#ffffff");
    expect(mix("#102030", "#304050", 0.5)).toBe("#203040");
    expect(mix(mix("#000000", "#ffffff", 0.5), "#000000", 0.5)).toBe("#404040");
  });

  it("reads a colour off a ramp: its stops at their places, a mix between them", () => {
    const ramp = ["#000000", "#808080", "#ffffff"];
    expect(rampAt(ramp, 0)).toBe("#000000");
    expect(rampAt(ramp, 0.5)).toBe("#808080");
    expect(rampAt(ramp, 1)).toBe("#ffffff");
    expect(rampAt(ramp, 0.25)).toBe("#404040");
    // Off either end is the end; a ramp of one colour is that colour.
    expect(rampAt(ramp, -1)).toBe("#000000");
    expect(rampAt(ramp, 2)).toBe("#ffffff");
    expect(rampAt(["#445d22"], 0.7)).toBe("#445d22");
  });

  it("draws a small mark as a dot and a larger one as its outline", () => {
    const ctx = {
      beginPath: vi.fn(), arc: vi.fn(), fill: vi.fn(), moveTo: vi.fn(), quadraticCurveTo: vi.fn(),
    };
    const rim = nodeRim("x");
    fillNode(ctx as unknown as CanvasRenderingContext2D, rim, 10, 10, 1.5);
    expect(ctx.arc).toHaveBeenCalledTimes(1);
    expect(ctx.quadraticCurveTo).not.toHaveBeenCalled();
    fillNode(ctx as unknown as CanvasRenderingContext2D, rim, 10, 10, 8);
    expect(ctx.quadraticCurveTo).toHaveBeenCalledTimes(rim.length);
    expect(ctx.fill).toHaveBeenCalledTimes(2);
  });

  it("reads the page's tokens, and falls back when one is not a plain hex", () => {
    const el = document.createElement("canvas");
    document.body.appendChild(el);
    el.style.setProperty("--bg", "#101010");
    el.style.setProperty("--sap-500", "#123456");
    el.style.setProperty("--brand-forest", "var(--nope)");
    const ink = readGraphInk(el);
    expect(ink.paper).toBe("#101010");
    expect(ink.greens).toEqual(["#445D22", "#49671d", "#123456", "#7ea055", "#a1bc83"]);
    el.remove();
  });

  it("bases the ambient field on quiet tones a step off the page: warm neutrals and a hint of green", () => {
    const el = document.createElement("canvas");
    document.body.appendChild(el);
    const ink = readGraphInk(el);
    const paper = rgb(ink.paper);
    for (const color of [...ink.quiet, ...ink.hint]) {
      const c = rgb(color);
      expect(c).toHaveLength(3);
      // Darker than the page, by a little: never further than --ink-300 is halfway.
      c.forEach((v, i) => {
        expect(v).toBeLessThan(paper[i]);
        expect(paper[i] - v).toBeLessThanOrEqual(45);
      });
    }
    // The neutrals are the page's own warm grey (red over green over blue); a hint leans green.
    for (const color of ink.quiet) { const [r, g, b] = rgb(color); expect(r).toBeGreaterThanOrEqual(g); expect(g).toBeGreaterThan(b); }
    for (const color of ink.hint) { const [r, g] = rgb(color); expect(g).toBeGreaterThan(r); }
    // The link between two ambient nodes is a neutral too, darker than the nodes it joins.
    const [lr, lg, lb] = rgb(ink.line);
    expect(lr).toBeGreaterThanOrEqual(lg);
    expect(lg).toBeGreaterThan(lb);
    expect(lr).toBeLessThan(rgb(ink.quiet[2])[0]);
    el.remove();
  });

  it("gives an ambient node a trace of a course colour, and no more than a trace", () => {
    const el = document.createElement("canvas");
    document.body.appendChild(el);
    const ink = readGraphInk(el);
    // Six course colours (the app graph's own first), then two neutrals.
    expect(ink.traces).toHaveLength(8);
    expect(ink.traces[0]).toBe(paletteFor(null));
    const seen = new Set<string>();
    ink.traces.forEach((course, trace) => {
      ink.quiet.forEach((neutral, i) => {
        const color = ambientColor(ink, { trace, shade: (i + 0.5) / ink.quiet.length, hint: false });
        seen.add(color);
        const c = rgb(color), from = rgb(neutral), to = rgb(course);
        // Two sevenths of the way from its neutral to its course colour, channel by channel.
        c.forEach((v, k) => expect(Math.abs(v - (from[k] + (to[k] - from[k]) * COURSE_TRACE))).toBeLessThanOrEqual(0.5));
      });
    });
    // So the field is not one grey: every trace and every neutral tells.
    expect(seen.size).toBe(ink.traces.length * ink.quiet.length);
    // The purple's trace leans lilac, the rust's warm: blue over green, red well over blue.
    const [, pg, pb] = rgb(ambientColor(ink, { trace: 2, shade: 0, hint: false }));
    expect(pb).toBeGreaterThan(pg);
    const [rr, , rb] = rgb(ambientColor(ink, { trace: 3, shade: 0, hint: false }));
    expect(rr - rb).toBeGreaterThan(40);
    // A hint node stays green whatever its trace says.
    for (const shade of [0, 0.99]) {
      const [r, g, b] = rgb(ambientColor(ink, { trace: 2, shade, hint: true }));
      expect(g).toBeGreaterThan(r);
      expect(g).toBeGreaterThan(b);
    }
    // An index off the list falls back to the first trace instead of to black.
    expect(ambientColor(ink, { trace: 99, shade: 0, hint: false })).toBe(ambientColor(ink, { trace: 0, shade: 0, hint: false }));
    el.remove();
  });

  it("draws every chapter in the app's green, darkest first", () => {
    const el = document.createElement("canvas");
    document.body.appendChild(el);
    const { greens } = readGraphInk(el);
    const light = (c: string) => rgb(c).reduce((a, b) => a + b, 0);
    // One step of the ramp a chapter, as chapterLayer.ts spreads them.
    const last = CHAPTERS.length - 1;
    for (let i = 0; i <= last; i++) {
      const [r, g, b] = rgb(rampAt(greens, i / last));
      expect(g).toBeGreaterThan(r);
      expect(r).toBeGreaterThan(b);
      if (i > 0) expect(light(rampAt(greens, i / last))).toBeGreaterThan(light(rampAt(greens, (i - 1) / last)));
    }
    expect(rampAt(greens, 0)).toBe(greens[0].toLowerCase());
    expect(rampAt(greens, 1)).toBe(greens[greens.length - 1].toLowerCase());
    el.remove();
  });
});

describe("plantPlot", () => {
  /** The widest screen's left edge: its 1080px column at the UI's scale, centred. */
  const columnLeft = (w: number, h: number) => (w - 1080 * uiScale(w, h)) / 2;
  /** How far a node's edge can be from the stem: the cluster's reach, the sway's share of its depth, the largest node. */
  const reach = (p: ReturnType<typeof plantPlot>) => p.lean + p.halfW + p.halfD * 0.2 + 9 * p.scale;

  it.each([[1440, 900], [1280, 720], [1920, 1080], [1100, 800]])("keeps the plant in the left margin at %i x %i", (w, h) => {
    const p = plantPlot(w, h);
    expect(p.presence).toBeGreaterThan(0.95);
    // Both its sides, nodes' own size and the sway included, are on the page and short of the column.
    expect(p.axis - reach(p)).toBeGreaterThan(0);
    expect(p.axis + reach(p)).toBeLessThan(columnLeft(w, h));
    // A cluster a chapter (seven), all between the mark and the foot of the page.
    expect(CHAPTERS).toHaveLength(7);
    expect(p.foot).toBeLessThan(h);
    expect(p.foot - CHAPTERS.length * p.pitch).toBeGreaterThan(60);
    // Each one's slot is still taller than its root node (10.5px at full size) is wide.
    expect(p.pitch).toBeGreaterThan(21 * p.scale * 3);
  });

  it("draws the nodes full size in a margin wide enough for them, and smaller in a narrower one", () => {
    expect(plantPlot(1440, 900).scale).toBe(1);
    expect(plantPlot(1280, 720).scale).toBe(1);
    const narrow = plantPlot(1100, 800).scale;
    expect(narrow).toBeLessThan(0.75);
    expect(narrow).toBeGreaterThanOrEqual(0.6);
  });

  it("draws the plant faint and small at the left edge where the page has no margin", () => {
    const p = plantPlot(390, 800);
    expect(p.presence).toBeLessThan(0.25);
    expect(p.axis).toBeLessThan(24);
    expect(p.scale).toBe(0.6);
  });
});
