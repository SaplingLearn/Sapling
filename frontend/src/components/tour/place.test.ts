import { describe, expect, it } from "vitest";
import { CARD_GAP, centerCard, EDGE, onScreen, placeCard, sameBox, SPOT_PAD, spotFor } from "./place";

const view = { w: 1280, h: 800 };
const card = { w: 352, h: 180 };

describe("spotFor", () => {
  it("pads the target", () => {
    expect(spotFor({ x: 100, y: 100, w: 80, h: 32 }, view)).toEqual({
      x: 100 - SPOT_PAD, y: 100 - SPOT_PAD, w: 80 + 2 * SPOT_PAD, h: 32 + 2 * SPOT_PAD,
    });
  });

  it("keeps a target bigger than the screen on it", () => {
    const s = spotFor({ x: -40, y: -200, w: 2000, h: 2000 }, view);
    expect(s.x).toBeGreaterThanOrEqual(0);
    expect(s.y).toBeGreaterThanOrEqual(0);
    expect(s.x + s.w).toBeLessThanOrEqual(view.w);
    expect(s.y + s.h).toBeLessThanOrEqual(view.h);
  });
});

describe("placeCard", () => {
  it("goes below a target with room under it, centred on it, the arrow on its centre", () => {
    const spot = { x: 500, y: 100, w: 100, h: 40 };
    const p = placeCard(spot, card, view);
    expect(p.side).toBe("bottom");
    expect(p.y).toBe(spot.y + spot.h + CARD_GAP);
    expect(p.x + p.arrow).toBe(spot.x + spot.w / 2);
  });

  it("goes above when there is no room below", () => {
    const spot = { x: 500, y: 700, w: 100, h: 40 };
    const p = placeCard(spot, card, view);
    expect(p.side).toBe("top");
    expect(p.y + card.h).toBe(spot.y - CARD_GAP);
  });

  it("takes the side asked for when it fits", () => {
    const p = placeCard({ x: 900, y: 300, w: 300, h: 200 }, card, view, "left");
    expect(p.side).toBe("left");
    expect(p.x + card.w).toBe(900 - CARD_GAP);
  });

  it("falls back to the default order when the side asked for has no room", () => {
    const p = placeCard({ x: 20, y: 100, w: 100, h: 40 }, card, view, "left");
    expect(p.side).toBe("bottom");
  });

  it("stays inside the screen near an edge, with the arrow still on the target", () => {
    const spot = { x: 1240, y: 100, w: 30, h: 30 };
    const p = placeCard(spot, card, view);
    expect(p.x + card.w).toBeLessThanOrEqual(view.w - EDGE);
    expect(p.arrow).toBeLessThanOrEqual(card.w - 20);
    expect(p.arrow).toBeGreaterThan(card.w / 2);
  });

  it("pins the card to the bottom when no side has room", () => {
    const p = placeCard({ x: 10, y: 10, w: 1260, h: 780 }, card, view);
    expect(p.side).toBeNull();
    expect(p.y + card.h).toBe(view.h - EDGE);
    expect(p.x).toBe((view.w - card.w) / 2);
  });

  it("fits a phone", () => {
    const phone = { w: 375, h: 667 };
    const p = placeCard({ x: 20, y: 120, w: 335, h: 48 }, { w: 351, h: 200 }, phone);
    expect(p.side).toBe("bottom");
    expect(p.x).toBe(EDGE);
  });
});

describe("onScreen and sameBox", () => {
  it("knows a target below the fold", () => {
    expect(onScreen({ x: 10, y: 900, w: 100, h: 40 }, view)).toBe(false);
    expect(onScreen({ x: 10, y: 300, w: 100, h: 40 }, view)).toBe(true);
  });

  it("treats sub-pixel jitter as the same place", () => {
    expect(sameBox({ x: 1, y: 1, w: 10, h: 10 }, { x: 1.2, y: 1, w: 10, h: 10.3 })).toBe(true);
    expect(sameBox({ x: 1, y: 1, w: 10, h: 10 }, { x: 2, y: 1, w: 10, h: 10 })).toBe(false);
  });
});

describe("placeCard with one side only", () => {
  // A wide panel low on the screen: no room below, room on the left.
  const spot = { x: 380, y: 140, w: 760, h: 520 };

  it("moves round to another side when it may", () => {
    expect(placeCard(spot, card, view, "bottom").side).toBe("left");
  });

  it("stays under the target, pinned to the bottom edge, when it must keep to its side", () => {
    const p = placeCard(spot, card, view, "bottom", true);
    expect(p.side).toBeNull();
    expect(p.y).toBe(view.h - card.h - EDGE);
    expect(p.x + card.w / 2).toBe(spot.x + spot.w / 2);
  });

  it("keeps its side when it fits", () => {
    expect(placeCard({ ...spot, h: 300 }, card, view, "bottom", true).side).toBe("bottom");
  });

  it("pins to the top edge instead when the bottom would cover the control to press", () => {
    const control = { x: 700, y: view.h - 80, w: 120, h: 40 };
    const p = placeCard(spot, card, view, "bottom", true, { clear: control });
    expect(p.y).toBe(EDGE);
    // A control the bottom edge leaves free keeps the card there.
    expect(placeCard(spot, card, view, "bottom", true, { clear: { ...control, y: 160 } }).y).toBe(view.h - card.h - EDGE);
  });
});

describe("placeCard inside a dialog", () => {
  // A course list in the middle of a dialog, its Cancel and folder picker below.
  const dialog = { x: 390, y: 154, w: 560, h: 492 };
  const spot = { x: 402, y: 366, w: 536, h: 86 };
  const controls = [{ x: 414, y: 498, w: 512, h: 46 }, { x: 700, y: 572, w: 120, h: 46 }];

  it("would go below with nothing to keep clear", () => {
    expect(placeCard(spot, card, view).side).toBe("bottom");
  });

  it("passes over a side that hides the dialog's controls, and sits outside the dialog when it can", () => {
    const p = placeCard(spot, card, view, undefined, false, { controls, within: dialog });
    expect(p.side).toBe("left");
  });

  it("sits beside the dialog, with no arrow, when every side of a button would hide another control", () => {
    // "Add to Library" at the dialog's bottom right: Cancel to its left, a picker above.
    const button = { x: 812, y: 568, w: 150, h: 56 };
    const near = [{ x: 730, y: 572, w: 70, h: 46 }, { x: 380, y: 498, w: 576, h: 46 }];
    const big = { x: 348, y: 154, w: 640, h: 492 };
    const p = placeCard(button, { w: 320, h: 180 }, view, undefined, false, { controls: near, within: big });
    expect(p.side).toBeNull();
    expect(p.x + 320).toBeLessThanOrEqual(big.x + CARD_GAP);
    expect(p.y + 180).toBeGreaterThan(button.y);
  });

  it("sits outside the dialog over the preferred side; with no dialog, keeps the preferred side", () => {
    expect(placeCard(spot, card, view, "bottom", false, { controls: [], within: dialog }).side).toBe("left");
    expect(placeCard(spot, card, view, "bottom", false, { controls: [] }).side).toBe("bottom");
  });
});

describe("centerCard", () => {
  it("puts a welcome in the middle of the screen, with no arrow", () => {
    const p = centerCard({ w: 400, h: 300 }, view);
    expect([p.x, p.y, p.side]).toEqual([440, 250, null]);
  });

  it("keeps it on a screen smaller than the card", () => {
    const p = centerCard({ w: 400, h: 900 }, view);
    expect(p.y).toBe(EDGE);
  });
});
