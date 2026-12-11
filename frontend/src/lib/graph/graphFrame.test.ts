import { describe, expect, it, vi } from "vitest";
import { placeFromFrame, takeFrame, type GraphFrame } from "./graphFrame";

const FRAME: GraphFrame = {
  size: { width: 400, height: 300 },
  view: { tx: 10, ty: 20, scale: 0.5 },
  places: new Map([["a", { x: 1, y: 2 }], ["root", { x: 5, y: 6 }]]),
};
const nodes = () => [
  { id: "a", x: 50, y: 50, vx: 3, vy: -2 },
  { id: "root", x: 80, y: 80, fx: 80, fy: 80 },
  { id: "new", x: 9, y: 9 },
];

describe("placeFromFrame", () => {
  it("puts each recorded node at its place, at rest; a pinned one stays pinned there", () => {
    const ns = nodes();
    expect([...placeFromFrame(ns, FRAME, { width: 400, height: 300 })]).toEqual(["a", "root"]);
    expect(ns[0]).toMatchObject({ x: 1, y: 2, vx: 0, vy: 0 });
    expect(ns[1]).toMatchObject({ x: 5, y: 6, fx: 5, fy: 6 });
    // A node the frame never saw keeps its planned place.
    expect(ns[2]).toMatchObject({ x: 9, y: 9 });
  });

  it("places nothing at another size: the places no longer hold", () => {
    const ns = nodes();
    expect(placeFromFrame(ns, FRAME, { width: 401, height: 300 }).size).toBe(0);
    expect(ns[0]).toMatchObject({ x: 50, y: 50 });
  });
});

describe("takeFrame", () => {
  it("is taken once, by the first layout with nodes", () => {
    const held = { current: FRAME as GraphFrame | null };
    const reopen = vi.fn();
    expect(takeFrame(held, [], { width: 400, height: 300 }, reopen)).toBe(false);
    expect(held.current).toBe(FRAME);
    expect(takeFrame(held, nodes(), { width: 400, height: 300 }, reopen)).toBe(true);
    expect(reopen).toHaveBeenCalledWith(FRAME, new Set(["a", "root"]));
    expect(held.current).toBeNull();
    expect(takeFrame(held, nodes(), { width: 400, height: 300 }, reopen)).toBe(false);
    expect(reopen).toHaveBeenCalledTimes(1);
  });

  it("is spent even when nothing could be placed", () => {
    const held = { current: FRAME as GraphFrame | null };
    const reopen = vi.fn();
    expect(takeFrame(held, nodes(), { width: 640, height: 300 }, reopen)).toBe(false);
    expect(reopen).not.toHaveBeenCalled();
    expect(held.current).toBeNull();
  });
});
