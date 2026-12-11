/**
 * Graph Mode's camera and stage maths, ported from the prototype
 * (`docs/design/graph-mode-prototype/Main-any-size.dc.html`; build spec
 * sections "Screen sizes", 6.3 and 6.4). Pure functions only: the frame loop
 * in `components/graphMode/useStage.ts` owns the state and calls these.
 *
 * Coordinates. The map is laid out in WORLD units around the stage centre
 * (720, 450). The STAGE is a fixed 1440×900 box centred in the window: a
 * bigger window shows more map round it, never a bigger map (Rule 5: nothing
 * scales). A LOCAL point is a window point less the stage's offset, so local
 * (720, 450) is always the window's centre.
 */

export type Pt = { x: number; y: number };

export const STAGE_W = 1440;
export const STAGE_H = 900;
export const CX = 720;
export const CY = 450;

/** The zoom Graph Mode opens at, and Fit returns to. */
export const OPEN_ZOOM = 0.55;
export const MIN_ZOOM = 0.32;
export const MAX_ZOOM = 1.7;

/** Where the camera is going: the world point at the window's centre, and the zoom. */
export type Cam = { x: number; y: number; s: number };
/** Where the view is now: scale, translate (stage px) and the plane's tilt (deg). */
export type View = { s: number; tx: number; ty: number; rx: number; ry: number };
/** The map's extent in world units: what panning is held inside, and what the minimap draws. */
export type Bounds = { x0: number; y0: number; w: number; h: number };

export const OPEN_CAM: Cam = { x: CX, y: CY, s: OPEN_ZOOM };

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => v * v * (3 - 2 * v);

/** The stage's top-left in a `w`×`h` window. */
export function stageOffset(w: number, h: number): Pt {
  return { x: Math.round((w - STAGE_W) / 2), y: Math.round((h - STAGE_H) / 2) };
}

/** A window point as a local (stage) point. */
export function toLocal(clientX: number, clientY: number, rect: { left: number; top: number }, off: Pt): Pt {
  return { x: clientX - rect.left - off.x, y: clientY - rect.top - off.y };
}

/** The pointer as −1..1 across half the window each way. */
export function pointerNorm(local: Pt, off: Pt): Pt {
  return { x: (local.x - CX) / (CX + off.x), y: (local.y - CY) / (CY + off.y) };
}

/** One frame's step size: 1 at 60fps, held to 50ms so a stalled tab cannot jump. */
export function frameK(dtSeconds: number): number {
  return Math.min(0.05, Math.max(0, dtSeconds)) * 60;
}

/** How far the view closes on its target in a frame of size `k`. */
export function ease(k: number): number {
  return 1 - Math.pow(0.92, k);
}

export const clampZoom = (s: number) => Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, s));

/** The view a camera is asking for. */
export function viewTarget(cam: Cam): { s: number; tx: number; ty: number } {
  return { s: cam.s, tx: -(cam.x - CX) * cam.s, ty: -(cam.y - CY) * cam.s };
}

/** Keep the camera on the map: its bounds less 200 (x) and 150 (y). */
export function clampCam(cam: Cam, b: Bounds): Cam {
  const lox = b.x0 + 200;
  const hix = b.x0 + b.w - 200;
  const loy = b.y0 + 150;
  const hiy = b.y0 + b.h - 150;
  return {
    s: cam.s,
    // A map smaller than the inset has nowhere to pan: hold its middle.
    x: lox > hix ? b.x0 + b.w / 2 : Math.max(lox, Math.min(hix, cam.x)),
    y: loy > hiy ? b.y0 + b.h / 2 : Math.max(loy, Math.min(hiy, cam.y)),
  };
}

/** Fly to a world point, optionally at a new zoom. */
export function fly(cam: Cam, x: number, y: number, s: number | null, b: Bounds): Cam {
  return clampCam({ x, y, s: s == null ? cam.s : clampZoom(s) }, b);
}

/** Zoom by `f` about a local point (the cursor), or the stage centre. */
export function zoomBy(cam: Cam, f: number, b: Bounds, at: Pt = { x: CX, y: CY }): Cam {
  const wx = cam.x + (at.x - CX) / cam.s;
  const wy = cam.y + (at.y - CY) / cam.s;
  const s = clampZoom(cam.s * f);
  return fly(cam, wx - (at.x - CX) / s, wy - (at.y - CY) / s, s, b);
}

/** The wheel's zoom factor. */
export const wheelFactor = (deltaY: number) => Math.pow(1.0015, -deltaY);

/** The camera while the map is dragged from `c0` by a local-pixel delta. */
export function panBy(c0: Pt, cam: Cam, dx: number, dy: number, b: Bounds): Cam {
  return clampCam({ s: cam.s, x: c0.x - dx / cam.s, y: c0.y - dy / cam.s }, b);
}

/** Step the view toward the camera. While panning it follows directly. */
export function stepView(v: View, cam: Cam, ptr: Pt, k: number, panning: boolean, flat = false): View {
  const tg = viewTarget(cam);
  const e = ease(k);
  const rx = flat ? 0 : 9 - ptr.y * 2.5;
  const ry = flat ? 0 : ptr.x * 3.5;
  return {
    s: panning ? tg.s : v.s + (tg.s - v.s) * e,
    tx: panning ? tg.tx : v.tx + (tg.tx - v.tx) * e,
    ty: panning ? tg.ty : v.ty + (tg.ty - v.ty) * e,
    // The plane tilts at half the camera's rate.
    rx: v.rx + (rx - v.rx) * e * 0.5,
    ry: v.ry + (ry - v.ry) * e * 0.5,
  };
}

/** Far-zoom factor: 0 above 45% zoom, 1 at 30% and below. */
export function leanTarget(s: number): number {
  return smooth(clamp01((0.45 - s) / 0.15));
}

export function stepLean(leanF: number, s: number, k: number): number {
  return leanF + (leanTarget(s) - leanF) * ease(k) * 0.6;
}

/** 0 at the opening zoom, 1 at full zoom in: concepts grow back to full size. */
export function zoomGrow(s: number): number {
  return smooth(clamp01((s - OPEN_ZOOM) / (MAX_ZOOM - OPEN_ZOOM)));
}

/** How far a node is shrunk at the opening zoom, growing back to full size by
 *  MAX_ZOOM. The prototype's 0.4 / 0.55 assumed a dense map; on an ordinary
 *  student's graph that left the nodes too small to read from the opening
 *  view, so they start nearer their full size. */
const OPEN_SHRINK_HUB = 0.2;
const OPEN_SHRINK_CONCEPT = 0.3;

/** A node's radius in world units. `nsF` is 1 in Graph Mode (0 only mid-transition). */
export function rOf(hub: boolean, belief: number, s: number, nsF = 1): number {
  const r = hub ? 28 : 8 + belief * 12;
  return r * (1 - nsF * (hub ? OPEN_SHRINK_HUB : OPEN_SHRINK_CONCEPT) * (1 - zoomGrow(s)));
}

/** The radius as drawn: blended toward a small dot as the view leans far out. */
export function sizeAt(hub: boolean, belief: number, s: number, lean: number, nsF = 1): number {
  const r0 = rOf(hub, belief, s, nsF);
  const dot = (hub ? 9 : 2.6 + belief * 2.6) / s;
  return r0 + (Math.min(r0, dot) - r0) * clamp01(lean);
}

/** A tile's centre offset from its concept along the up-right diagonal, in screen px. */
export function tileOffset(screenRadius: number, lean: number): number {
  const h = 10 * (1 - lean * 0.3);
  return (screenRadius + h * 1.15) * 0.7071;
}

/** How much labels and badges shrink between 84% zoom and 67%. */
export function textScale(s: number): number {
  return Math.max(0.8, Math.min(1, s / 0.84));
}

/** Half-width of links at the opening zoom, back to full by 170%. */
export function linkScale(s: number, nsF = 1): number {
  return 1 - nsF * 0.5 * (1 - zoomGrow(s));
}

export function toWorld(p: Pt, v: Pick<View, "s" | "tx" | "ty">): Pt {
  return { x: CX + (p.x - CX - v.tx) / v.s, y: CY + (p.y - CY - v.ty) / v.s };
}

export function toScreen(n: Pt, v: Pick<View, "s" | "tx" | "ty">): Pt {
  return { x: CX + v.tx + (n.x - CX) * v.s, y: CY + v.ty + (n.y - CY) * v.s };
}

/** A flat stage point → where it lands after the plane's perspective tilt. */
export function project(p: Pt, v: Pick<View, "rx" | "ry">): Pt {
  const a = (v.ry * Math.PI) / 180;
  const b = (v.rx * Math.PI) / 180;
  const X = p.x - CX;
  const Y = p.y - CY;
  const X1 = X * Math.cos(a);
  const Z1 = -X * Math.sin(a);
  const Y2 = Y * Math.cos(b) - Z1 * Math.sin(b);
  const Z2 = Y * Math.sin(b) + Z1 * Math.cos(b);
  const w = 1 - Z2 / 1800;
  return { x: CX + X1 / w, y: CY + Y2 / w };
}

/** The reverse of `project`: the flat stage point that lands on `p` after the
 *  tilt. The tilt is a few degrees, so stepping by the miss closes in fast. */
export function unproject(p: Pt, v: Pick<View, "rx" | "ry">): Pt {
  let q = { x: p.x, y: p.y };
  for (let i = 0; i < 6; i++) {
    const at = project(q, v);
    q = { x: q.x + (p.x - at.x), y: q.y + (p.y - at.y) };
  }
  return q;
}

/** The circle that holds a set of concepts (world units), with a 12px margin on screen. */
export function ringOf(items: { x: number; y: number; r: number }[], s: number): { x: number; y: number; r: number } {
  let x = 0;
  let y = 0;
  for (const n of items) {
    x += n.x;
    y += n.y;
  }
  x /= items.length;
  y /= items.length;
  let r = 0;
  for (const n of items) r = Math.max(r, Math.hypot(n.x - x, n.y - y) + n.r);
  return { x, y, r: r + 12 / s };
}

/** Frame a set of concepts: a little left of centre and above, clear of Clov, at 60–95%. */
export function frameOn(ring: { x: number; y: number; r: number }, cam: Cam, b: Bounds): Cam {
  const s = Math.max(0.6, Math.min(0.95, 230 / ring.r));
  return fly(cam, ring.x + 70 / s, ring.y + 20 / s, s, b);
}

export const worldTransform = (v: View) =>
  `perspective(1800px) rotateX(${v.rx.toFixed(2)}deg) rotateY(${v.ry.toFixed(2)}deg) translate(${v.tx.toFixed(1)}px, ${v.ty.toFixed(1)}px) scale(${v.s.toFixed(4)})`;

/** The twin layer: same tilt, no scale, so text on it stays readable. */
export const overlayTransform = (v: View) =>
  `perspective(1800px) rotateX(${v.rx.toFixed(2)}deg) rotateY(${v.ry.toFixed(2)}deg)`;

/** Even-odd point-in-polygon, for the lasso. */
export function inPoly(pt: Pt, poly: Pt[]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x) c = !c;
  }
  return c;
}

/* ── The cockpit: the panels' own spring (6.3) ───────────────────────── */

export type Hud = {
  x: number; y: number; z: number; rx: number; ry: number;
  vx: number; vy: number; vz: number; vrx: number; vry: number;
  /** The map's own motion, smoothed. */
  svx: number; svy: number; svs: number;
  ltx: number; lty: number; ls: number;
};

export const restHud = (v: View): Hud => ({
  x: 0, y: 0, z: 0, rx: 0, ry: 0, vx: 0, vy: 0, vz: 0, vrx: 0, vry: 0, svx: 0, svy: 0, svs: 0, ltx: v.tx, lty: v.ty, ls: v.s,
});

/** tanh-shaped: grows with speed and never hits a wall. */
function soft(v: number, m: number): number {
  const e = Math.exp((2 * v) / m);
  return (m * (e - 1)) / (e + 1);
}

const HUD_AXES = ["x", "y", "z", "rx", "ry"] as const;

/** One frame of the panels' spring: they sway with the map's motion and turn to the pointer. */
export function stepHud(h: Hud, v: View, ptr: Pt, k: number, on = true): Hud {
  const ik = 1 / Math.max(k, 0.25);
  const sm = 1 - Math.pow(0.7, k);
  const next: Hud = { ...h };
  next.svx += ((v.tx - h.ltx) * ik - h.svx) * sm;
  next.svy += ((v.ty - h.lty) * ik - h.svy) * sm;
  next.svs += ((v.s - h.ls) * ik - h.svs) * sm;
  next.ltx = v.tx;
  next.lty = v.ty;
  next.ls = v.s;
  const g = on ? 1 : 0;
  const target = {
    x: g * (-ptr.x * 8 + soft(next.svx * 1.6, 18)),
    y: g * (-ptr.y * 5 + soft(next.svy * 1.6, 12)),
    z: g * soft(next.svs * 900, 26),
    ry: g * (ptr.x * 3.5 + soft(next.svx * 0.35, 5)),
    rx: g * (-ptr.y * 2.5 - soft(next.svy * 0.3, 4)),
  };
  const damp = Math.pow(0.8, k);
  for (const q of HUD_AXES) {
    const vq = `v${q}` as "vx" | "vy" | "vz" | "vrx" | "vry";
    next[vq] = (h[vq] + (target[q] - h[q]) * 0.055 * k) * damp;
    next[q] = h[q] + next[vq] * k;
  }
  return next;
}

/** A hovered panel turns to face you: its lean eases to 0. */
export function stepHover(h: number, hovered: boolean, k: number): number {
  return h + ((hovered ? 1 : 0) - h) * Math.min(1, 0.16 * k);
}
