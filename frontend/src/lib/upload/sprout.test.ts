import { describe, expect, it } from "vitest";

import {
  BUD_COUNT,
  BUD_RADIUS,
  LEAF_COUNT,
  LEAF_RADIUS,
  ROOT_RADIUS,
  SPROUT_CAPACITY,
  SPROUT_CENTRE,
  SPROUT_HEIGHT,
  SPROUT_SLOTS,
  SPROUT_WIDTH,
  linkFor,
  sproutConcepts,
} from "./sprout";

const radius = (kind: "leaf" | "bud") => (kind === "leaf" ? LEAF_RADIUS : BUD_RADIUS);

describe("sprout layout", () => {
  it("has eight leaves, then sixteen buds", () => {
    expect(SPROUT_SLOTS).toHaveLength(SPROUT_CAPACITY);
    expect(SPROUT_SLOTS.slice(0, LEAF_COUNT).every(s => s.kind === "leaf")).toBe(true);
    expect(SPROUT_SLOTS.slice(LEAF_COUNT).every(s => s.kind === "bud")).toBe(true);
    expect(SPROUT_SLOTS.length - LEAF_COUNT).toBe(BUD_COUNT);
  });

  it("keeps every mark, and room for a leaf's caption, inside the canvas", () => {
    for (const slot of SPROUT_SLOTS) {
      const r = radius(slot.kind);
      // A caption sits on the far side of a leaf: about 20px above or below.
      const top = slot.label === "above" ? 22 : 0;
      const bottom = slot.label === "below" ? 22 : 0;
      expect(slot.x - r).toBeGreaterThan(0);
      expect(slot.x + r).toBeLessThan(SPROUT_WIDTH);
      expect(slot.y - r - top).toBeGreaterThan(0);
      expect(slot.y + r + bottom).toBeLessThan(SPROUT_HEIGHT);
    }
  });

  it("puts no two marks on top of each other, and none on the centre", () => {
    SPROUT_SLOTS.forEach((a, i) => {
      const fromCentre = Math.hypot(a.x - SPROUT_CENTRE.x, a.y - SPROUT_CENTRE.y);
      expect(fromCentre, `slot ${i}`).toBeGreaterThan(ROOT_RADIUS + radius(a.kind) + 6);
      SPROUT_SLOTS.slice(i + 1).forEach((b, j) => {
        const gap = Math.hypot(a.x - b.x, a.y - b.y) - radius(a.kind) - radius(b.kind);
        expect(gap, `slots ${i} and ${i + 1 + j}`).toBeGreaterThan(4);
      });
    });
  });

  it("captions a leaf on the side away from the centre, and no bud", () => {
    for (const slot of SPROUT_SLOTS) {
      if (slot.kind === "bud") expect(slot.label).toBeNull();
      else expect(slot.label).toBe(slot.y < SPROUT_CENTRE.y ? "above" : "below");
    }
  });

  it("draws a link from rim to rim", () => {
    for (const slot of SPROUT_SLOTS) {
      const link = linkFor(slot);
      const start = Math.hypot(link.x1 - slot.from.x, link.y1 - slot.from.y);
      const end = Math.hypot(link.x2 - slot.x, link.y2 - slot.y);
      expect(start).toBeCloseTo(slot.from.r);
      expect(end).toBeCloseTo(radius(slot.kind));
    }
  });

  it("starts an outer bud's link at the bud one ring in", () => {
    const inner = SPROUT_SLOTS.slice(LEAF_COUNT, LEAF_COUNT + BUD_COUNT / 2);
    const outer = SPROUT_SLOTS.slice(LEAF_COUNT + BUD_COUNT / 2);
    outer.forEach((slot, i) => {
      expect(slot.from).toEqual({ x: inner[i].x, y: inner[i].y, r: BUD_RADIUS });
    });
  });
});

describe("sproutConcepts", () => {
  it("lists finished files' concepts in the order the files finished", () => {
    const out = sproutConcepts([
      { finishedSeq: 1, concepts: ["Trees", "Heaps"] },
      { concepts: ["Unfinished"] },
      { finishedSeq: 0, concepts: ["Graphs"] },
    ]);
    expect(out.map(c => c.name)).toEqual(["Graphs", "Trees", "Heaps"]);
    expect(out.map(c => [c.batch, c.order])).toEqual([[0, 0], [1, 0], [1, 1]]);
  });

  it("counts a concept two files share once, whatever its case", () => {
    const out = sproutConcepts([
      { finishedSeq: 0, concepts: ["Graphs", "Trees"] },
      { finishedSeq: 1, concepts: ["graphs ", "Heaps"] },
    ]);
    expect(out.map(c => c.name)).toEqual(["Graphs", "Trees", "Heaps"]);
    // The skipped duplicate leaves no gap in the second file's stagger.
    expect(out[2]).toMatchObject({ batch: 1, order: 0 });
  });

  it("only appends as more files finish, so a concept keeps its place", () => {
    const first = { finishedSeq: 0, concepts: ["A", "B"] };
    const before = sproutConcepts([{ concepts: undefined }, first]);
    const after = sproutConcepts([{ finishedSeq: 1, concepts: ["C"] }, first]);
    expect(after.slice(0, before.length)).toEqual(before);
    expect(after).toHaveLength(3);
  });

  it("is empty until a file finishes", () => {
    expect(sproutConcepts([{}, { concepts: ["Early"] }])).toEqual([]);
  });
});
