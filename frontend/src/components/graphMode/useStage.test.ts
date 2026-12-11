import { describe, expect, it } from "vitest";
import { ease, leanTarget, OPEN_ZOOM } from "@/lib/graphMode/camera";
import { zoomToDraw, type Zoom } from "./useStage";

/** Ease the view from `from` to `to` as the loop does at 60Hz, counting the renders. */
function glide(from: number, to: number, frames = 240): { renders: number; drawn: Zoom; view: number } {
  let view = from;
  let lean = leanTarget(from);
  let drawn: Zoom = { s: from, lean };
  let renders = 0;
  for (let i = 0; i < frames; i++) {
    view += (to - view) * ease(1);
    lean += (leanTarget(view) - lean) * ease(1) * 0.6;
    const next = zoomToDraw(view, lean, to, drawn);
    if (next) {
      drawn = next;
      renders += 1;
    }
  }
  return { renders, drawn, view };
}

describe("zoomToDraw", () => {
  it("redraws a handful of times for a wheel notch, not once a frame", () => {
    const { renders } = glide(OPEN_ZOOM, OPEN_ZOOM * 1.2);
    expect(renders).toBeGreaterThan(0);
    expect(renders).toBeLessThanOrEqual(5);
  });

  it("draws the map at exactly the zoom and lean it comes to rest at", () => {
    for (const to of [0.33, 0.4, 0.9, 1.7]) {
      const { drawn } = glide(OPEN_ZOOM, to);
      expect(drawn).toEqual({ s: to, lean: leanTarget(to) });
    }
  });

  it("draws nothing at rest", () => {
    expect(zoomToDraw(OPEN_ZOOM, 0, OPEN_ZOOM, { s: OPEN_ZOOM, lean: 0 })).toBeNull();
  });
});
