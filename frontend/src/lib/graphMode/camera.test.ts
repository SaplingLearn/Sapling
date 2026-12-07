import { describe, expect, it } from "vitest";
import {
  CX, CY, MAX_ZOOM, MIN_ZOOM, OPEN_CAM, OPEN_ZOOM,
  clampCam, ease, frameK, frameOn, inPoly, leanTarget, linkScale, panBy, pointerNorm, project, rOf, restHud,
  ringOf, sizeAt, stageOffset, stepHover, stepHud, stepLean, stepView, textScale, tileOffset, toLocal, toScreen,
  toWorld, viewTarget, wheelFactor, zoomBy, zoomGrow, type Bounds, type View,
} from "./camera";

// The prototype's own map bounds.
const MB: Bounds = { x0: -350, y0: -283, w: 2140, h: 1466 };
const FLAT: View = { s: OPEN_ZOOM, tx: 0, ty: 0, rx: 0, ry: 0 };

describe("the stage in the window (Screen sizes)", () => {
  it.each([
    [1280, 720, -80, -90],
    [1366, 768, -37, -66],
    [1440, 900, 0, 0],
    [1536, 864, 48, -18],
    [1920, 1080, 240, 90],
    [2560, 1440, 560, 270],
  ])("centres the 1440×900 stage in a %i×%i window", (w, h, x, y) => {
    expect(stageOffset(w, h)).toEqual({ x, y });
  });

  it("puts local (720, 450) at the window's centre at every size", () => {
    for (const [w, h] of [[1280, 720], [1920, 1080], [2560, 1440]]) {
      const off = stageOffset(w, h);
      expect(toLocal(w / 2, h / 2, { left: 0, top: 0 }, off)).toEqual({ x: CX, y: CY });
    }
  });

  it("normalises the pointer to half the window, not half the stage", () => {
    const off = stageOffset(1920, 1080);
    const corner = toLocal(1920, 1080, { left: 0, top: 0 }, off);
    expect(pointerNorm(corner, off)).toEqual({ x: 1, y: 1 });
    expect(pointerNorm(toLocal(0, 0, { left: 0, top: 0 }, off), off)).toEqual({ x: -1, y: -1 });
    expect(pointerNorm({ x: CX, y: CY }, off)).toEqual({ x: 0, y: 0 });
  });

  it("takes the window's own offset on the page into account", () => {
    expect(toLocal(300, 200, { left: 100, top: 50 }, { x: 0, y: 0 })).toEqual({ x: 200, y: 150 });
  });
});

describe("the frame clock", () => {
  it("is 1 at 60fps and held to 50ms", () => {
    expect(frameK(1 / 60)).toBeCloseTo(1);
    expect(frameK(1)).toBeCloseTo(3);
    expect(frameK(-1)).toBe(0);
  });

  it("closes 8% a frame: about 95% in 0.6s", () => {
    expect(ease(1)).toBeCloseTo(0.08);
    let left = 1;
    for (let i = 0; i < 36; i++) left *= 1 - ease(1);
    expect(1 - left).toBeGreaterThan(0.94);
    expect(1 - left).toBeLessThan(0.96);
  });
});

describe("the camera", () => {
  it("opens at 55% on the stage centre, which is a still view", () => {
    expect(viewTarget(OPEN_CAM)).toEqual({ s: 0.55, tx: -0, ty: -0 });
  });

  it("eases the view toward the camera and follows directly while panning", () => {
    const cam = { x: 900, y: 500, s: 1 };
    const stepped = stepView(FLAT, cam, { x: 0, y: 0 }, 1, false);
    expect(stepped.s).toBeCloseTo(0.55 + (1 - 0.55) * 0.08);
    expect(stepped.tx).toBeCloseTo(-180 * 0.08);
    const dragged = stepView(FLAT, cam, { x: 0, y: 0 }, 1, true);
    expect(dragged).toMatchObject({ s: 1, tx: -180, ty: -50 });
  });

  it("tilts the plane with the pointer at half the camera's rate", () => {
    const v = stepView(FLAT, OPEN_CAM, { x: 1, y: -1 }, 1, false);
    expect(v.rx).toBeCloseTo((9 + 2.5) * 0.08 * 0.5);
    expect(v.ry).toBeCloseTo(3.5 * 0.08 * 0.5);
    // Flat (the transition's exit, reduced motion): the tilt eases back to 0.
    const back = stepView({ ...FLAT, rx: 9, ry: 3 }, OPEN_CAM, { x: 1, y: 1 }, 1, false, true);
    expect(back.rx).toBeLessThan(9);
    expect(back.ry).toBeLessThan(3);
  });

  it("zooms about the cursor: the world point under it stays put", () => {
    const at = { x: 1000, y: 300 };
    const before = toWorld(at, { ...viewTarget(OPEN_CAM) });
    const cam = zoomBy(OPEN_CAM, 1.2, MB, at);
    expect(cam.s).toBeCloseTo(0.66);
    const after = toWorld(at, { ...viewTarget(cam) });
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });

  it("holds the zoom between 32% and 170%", () => {
    expect(zoomBy(OPEN_CAM, 0.01, MB).s).toBe(MIN_ZOOM);
    expect(zoomBy(OPEN_CAM, 100, MB).s).toBe(MAX_ZOOM);
  });

  it("reads the wheel as 1.0015 to the power of −deltaY", () => {
    expect(wheelFactor(-100)).toBeCloseTo(Math.pow(1.0015, 100));
    expect(wheelFactor(0)).toBe(1);
  });

  it("keeps the camera on the map, 200 and 150 inside its bounds", () => {
    expect(clampCam({ x: -9999, y: -9999, s: 1 }, MB)).toEqual({ x: -150, y: -133, s: 1 });
    expect(clampCam({ x: 9999, y: 9999, s: 1 }, MB)).toEqual({ x: 1590, y: 1033, s: 1 });
    // A map too small to pan holds its middle.
    expect(clampCam({ x: 0, y: 0, s: 1 }, { x0: 600, y0: 400, w: 240, h: 100 })).toEqual({ x: 720, y: 450, s: 1 });
  });

  it("pans by the drag in world units", () => {
    const cam = panBy({ x: 720, y: 450 }, { x: 720, y: 450, s: 0.5 }, 100, -50, MB);
    expect(cam).toEqual({ x: 520, y: 550, s: 0.5 });
  });

  it("round-trips a point between the world and the screen", () => {
    const v = { s: 0.8, tx: 40, ty: -25 };
    const p = { x: 310, y: 990 };
    const back = toWorld(toScreen(p, v), v);
    expect(back.x).toBeCloseTo(p.x);
    expect(back.y).toBeCloseTo(p.y);
  });

  it("leaves the stage centre where it is under any tilt", () => {
    expect(project({ x: CX, y: CY }, { rx: 9, ry: 3.5 })).toEqual({ x: CX, y: CY });
    const flat = project({ x: 100, y: 800 }, { rx: 0, ry: 0 });
    expect(flat.x).toBeCloseTo(100);
    expect(flat.y).toBeCloseTo(800);
  });

  it("frames a group left of centre and above, between 60% and 95%", () => {
    const ring = ringOf([{ x: 700, y: 400, r: 10 }, { x: 900, y: 400, r: 10 }], 0.55);
    expect(ring.x).toBe(800);
    expect(ring.r).toBeCloseTo(110 + 12 / 0.55);
    const cam = frameOn(ring, OPEN_CAM, MB);
    expect(cam.s).toBeGreaterThanOrEqual(0.6);
    expect(cam.s).toBeLessThanOrEqual(0.95);
    expect(cam.x).toBeCloseTo(800 + 70 / cam.s);
    expect(cam.y).toBeCloseTo(400 + 20 / cam.s);
    expect(frameOn({ x: 720, y: 450, r: 1 }, OPEN_CAM, MB).s).toBe(0.95);
    expect(frameOn({ x: 720, y: 450, r: 9999 }, OPEN_CAM, MB).s).toBe(0.6);
  });
});

describe("sizes by zoom (U5)", () => {
  it("leans far out below 45% and not at all above it", () => {
    expect(leanTarget(0.45)).toBe(0);
    expect(leanTarget(0.55)).toBe(0);
    expect(leanTarget(0.3)).toBe(1);
    expect(leanTarget(0.375)).toBeCloseTo(0.5);
    expect(stepLean(0, 0.3, 1)).toBeCloseTo(0.08 * 0.6);
  });

  it("draws concepts at 45% of their size at the opening zoom and full size at 170%", () => {
    expect(zoomGrow(0.55)).toBe(0);
    expect(zoomGrow(1.7)).toBe(1);
    expect(rOf(false, 0.5, 0.55)).toBeCloseTo(14 * 0.45);
    expect(rOf(false, 0.5, 1.7)).toBeCloseTo(14);
    expect(rOf(true, 0, 0.55)).toBeCloseTo(28 * 0.6);
    expect(rOf(true, 0, 1.7)).toBeCloseTo(28);
    // Mid-transition (nsF 0) it is the plain size.
    expect(rOf(false, 0.5, 0.55, 0)).toBeCloseTo(14);
  });

  it("blends to a small dot when fully leaned", () => {
    // The dot is the smaller of the concept's own size and (2.6 + mastery·2.6) / zoom px.
    expect(sizeAt(false, 0.5, 0.32, 1)).toBeCloseTo(Math.min(rOf(false, 0.5, 0.32), (2.6 + 1.3) / 0.32));
    expect(sizeAt(false, 1, 1.7, 1)).toBeCloseTo(5.2 / 1.7);
    expect(sizeAt(true, 0, 0.32, 1)).toBeCloseTo(Math.min(rOf(true, 0, 0.32), 9 / 0.32));
    expect(sizeAt(false, 0.5, 0.55, 0)).toBeCloseTo(rOf(false, 0.5, 0.55));
  });

  it("rests a tile on the rim, a little closer when leaned", () => {
    expect(tileOffset(10, 0)).toBeCloseTo((10 + 11.5) * 0.7071);
    expect(tileOffset(10, 1)).toBeCloseTo((10 + 7 * 1.15) * 0.7071);
  });

  it("scales text between 80% and 100% and links from half width", () => {
    expect(textScale(0.84)).toBe(1);
    expect(textScale(0.55)).toBe(0.8);
    expect(textScale(1.7)).toBe(1);
    expect(linkScale(0.55)).toBe(0.5);
    expect(linkScale(1.7)).toBe(1);
  });
});

describe("the lasso's hit test", () => {
  const square = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 0, y: 10 }];
  it("is inside or outside the loop", () => {
    expect(inPoly({ x: 5, y: 5 }, square)).toBe(true);
    expect(inPoly({ x: 15, y: 5 }, square)).toBe(false);
    expect(inPoly({ x: 5, y: -1 }, square)).toBe(false);
  });
});

describe("the cockpit's spring (6.3)", () => {
  it("is still when the map and the pointer are", () => {
    const h = stepHud(restHud(FLAT), FLAT, { x: 0, y: 0 }, 1);
    expect(h).toMatchObject({ x: 0, y: 0, z: 0, rx: 0, ry: 0 });
  });

  it("turns toward the pointer and settles there", () => {
    let h = restHud(FLAT);
    for (let i = 0; i < 400; i++) h = stepHud(h, FLAT, { x: 1, y: -1 }, 1);
    expect(h.x).toBeCloseTo(-8, 1);
    expect(h.y).toBeCloseTo(5, 1);
    expect(h.ry).toBeCloseTo(3.5, 1);
    expect(h.rx).toBeCloseTo(2.5, 1);
    expect(h.z).toBeCloseTo(0, 1);
  });

  it("sways with the map's motion and never past its soft limit", () => {
    let h = restHud(FLAT);
    let v = FLAT;
    for (let i = 0; i < 30; i++) {
      v = { ...v, tx: v.tx + 400 };
      h = stepHud(h, v, { x: 0, y: 0 }, 1);
    }
    expect(h.x).toBeGreaterThan(5);
    expect(h.x).toBeLessThan(18.5);
  });

  it("returns to rest when switched off", () => {
    let h = restHud(FLAT);
    for (let i = 0; i < 200; i++) h = stepHud(h, FLAT, { x: 1, y: 1 }, 1);
    for (let i = 0; i < 400; i++) h = stepHud(h, FLAT, { x: 1, y: 1 }, 1, false);
    expect(Math.abs(h.x)).toBeLessThan(0.05);
    expect(Math.abs(h.ry)).toBeLessThan(0.05);
  });

  it("eases a hovered panel to face you", () => {
    expect(stepHover(0, true, 1)).toBeCloseTo(0.16);
    expect(stepHover(1, false, 1)).toBeCloseTo(0.84);
    expect(stepHover(0, true, 100)).toBe(1);
  });
});
