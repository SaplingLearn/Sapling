"use client";

/**
 * Graph Mode's frame loop (build spec 6.3, 6.4 M7–M11): one
 * `requestAnimationFrame` loop that eases the view toward the camera, leans
 * the map plane and the panels, and writes the result straight to the DOM as
 * transforms and CSS variables. A pan or a tilt costs no render. A zoom
 * scales the world layer every frame, but React draws the map's sizes again
 * only when the zoom has moved a step (`ZOOM_STEP`) or come to rest, where it
 * draws them at exactly the zoom the view settles on.
 *
 * All the maths is `lib/graphMode/camera.ts`. The loop stops while the tab is
 * hidden. Under reduced motion there is no tilt, sway or flying: the view
 * jumps to where the camera is.
 */
import React from "react";
import {
  CX, CY, OPEN_CAM, OPEN_ZOOM,
  fly as flyCam, frameK, frameOn as frameCam, leanTarget, overlayTransform, panBy, pointerNorm, project, restHud, ringOf,
  stageOffset, stepHover, stepHud, stepLean, stepView, toLocal, toScreen, toWorld, viewTarget, wheelFactor,
  worldTransform, zoomBy as zoomCam,
  type Bounds, type Cam, type Hud, type Pt, type View,
} from "@/lib/graphMode/camera";
import { IS_TEST_MODE } from "@/lib/testMode";

/** The panels that turn to face the pointer while hovered. */
export type PaneKey = "lens" | "map" | "result" | "clov" | "bar";
const PANES: PaneKey[] = ["lens", "map", "result", "clov", "bar"];

/** Everything the loop holds, live. Read it in a frame callback, never in render. */
export type StageLive = {
  cam: Cam;
  view: View;
  lean: number;
  hud: Hud;
  hover: Record<PaneKey, number>;
  /** The pointer, −1..1 across half the window. */
  ptr: Pt;
  /** The 1440×900 stage's top-left in the window. */
  off: Pt;
  size: { w: number; h: number };
  /** Seconds since the loop started. */
  t: number;
  /** What `paint` last wrote, so an unchanged frame touches no DOM. */
  painted: Record<string, string>;
  /** The zoom the map was last rendered at; the twin layer makes up the rest. */
  shown: Zoom;
};

export type FrameFn = (live: StageLive, k: number) => void;

type Drag =
  | { kind: "pan"; p0: Pt; c0: Pt; moved: boolean }
  | { kind: "lasso"; pts: Pt[] };

export type StageOptions = {
  bounds: Bounds;
  reduced: boolean;
  /** Lasso mode: a drag draws a loop instead of panning. */
  lasso: boolean;
  /** Arriving from the dashboard: the plane starts flat and tilts up from there. */
  startFlat?: boolean;
  /** Leaving for the dashboard: the plane lies back flat. */
  flat?: boolean;
  /** A click on empty map that did not drag, as a local point. */
  onTap: (local: Pt) => void;
  /** A finished loop, as local points. */
  onLasso: (pts: Pt[]) => void;
};

/** While the view moves, React redraws the map's sizes each time the zoom has
 *  moved this far (in ln s, about 5%) or the lean this far: a few renders a
 *  wheel notch, not one a frame. The world layer's transform carries the
 *  zoom in between. */
const ZOOM_STEP = 0.05;
const LEAN_STEP = 0.05;
/** This close to its target, the view is drawn at the target itself, so the
 *  map at rest is drawn at exactly the zoom it rests at. */
const NEAR_ZOOM = 0.004;
const NEAR_LEAN = 0.01;

export type Zoom = { s: number; lean: number };

/** The zoom React should draw at now, or null to keep what it drew. */
export function zoomToDraw(view: number, lean: number, cam: number, drawn: Zoom): Zoom | null {
  const rest = { s: cam, lean: leanTarget(cam) };
  if (Math.abs(Math.log(view / cam)) < NEAR_ZOOM && Math.abs(lean - rest.lean) < NEAR_LEAN) {
    return rest.s === drawn.s && rest.lean === drawn.lean ? null : rest;
  }
  if (Math.abs(Math.log(view / drawn.s)) > ZOOM_STEP || Math.abs(lean - drawn.lean) > LEAN_STEP) return { s: view, lean };
  return null;
}

function initialLive(flat: boolean): StageLive {
  const view: View = { ...viewTarget(OPEN_CAM), rx: flat ? 0 : 9, ry: 0 };
  return {
    cam: { ...OPEN_CAM },
    view,
    lean: 0,
    hud: restHud(view),
    hover: { lens: 0, map: 0, result: 0, clov: 0, bar: 0 },
    ptr: { x: 0, y: 0 },
    off: { x: 0, y: 0 },
    size: { w: 1440, h: 900 },
    t: 0,
    painted: {},
    shown: { s: OPEN_ZOOM, lean: 0 },
  };
}

/**
 * Browser tests only (`NEXT_PUBLIC_TEST_MODE` builds): a journey sets
 * `window.__graphModeClock = { hold: true }` to stop the loop's clock, and
 * `steps` to let that many frames of `dt` seconds through, so it can look at
 * one frame of the transition at a time. No other build reads it.
 */
type TestClock = { hold?: boolean; steps?: number; dt?: number };

function heldDt(dt: number): number {
  if (!IS_TEST_MODE) return dt;
  const clock = (window as unknown as { __graphModeClock?: TestClock }).__graphModeClock;
  if (!clock?.hold) return dt;
  if (!clock.steps || clock.steps <= 0) return 0;
  clock.steps -= 1;
  return clock.dt ?? 1 / 60;
}

/**
 * The elements that lean with the cockpit: every panel (`Pane`) and the
 * ground's dots. The tilt's variables are written on these alone, never on
 * the Graph Mode root: a custom property is inherited, so one written on the
 * root restyled every node on the map each frame the pointer moved. A pane
 * gets the spring and its own hover; the ground gets the pointer's slide.
 * One Graph Mode screen is open at a time, so the set is module-wide.
 */
type TiltTarget = { pane: PaneKey | null; was: Record<string, string> };
const tiltTargets = new Map<HTMLElement, TiltTarget>();
const SPRING = ["--px", "--py", "--pz", "--rx", "--ry"] as const;
/** The last values written, for an element that mounts between frames. */
let tiltNow: Record<string, string> = {};

function writeTilt(el: HTMLElement, target: TiltTarget, vals: Record<string, string>) {
  const keys = target.pane ? [...SPRING, `--h-${target.pane}`] : ["--gx"];
  for (const key of keys) {
    const value = vals[key];
    if (value === undefined || target.was[key] === value) continue;
    target.was[key] = value;
    el.style.setProperty(key, value);
  }
}

const tiltRefs = new Map<string, (el: HTMLElement | null) => (() => void) | undefined>();

/** A callback ref that has the stage lean this element: a pane, or the ground (null). Stable per key. */
export function tiltRef(pane: PaneKey | null) {
  const key = pane ?? "ground";
  let ref = tiltRefs.get(key);
  if (!ref) {
    ref = (el: HTMLElement | null) => {
      if (!el) return undefined;
      const target: TiltTarget = { pane, was: {} };
      tiltTargets.set(el, target);
      writeTilt(el, target, tiltNow);
      return () => {
        tiltTargets.delete(el);
      };
    };
    tiltRefs.set(key, ref);
  }
  return ref;
}

/** The twin layer's offset, scaled by what the map's render lags the view by. */
function twinInnerTransform(live: StageLive): string {
  const { tx, ty, s } = live.view;
  const r = s / live.shown.s;
  const at = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
  if (Math.abs(r - 1) < 5e-5) return at;
  // Scaled about the stage's centre, as the world layer is.
  return `translate(${(tx + CX * (1 - r)).toFixed(1)}px, ${(ty + CY * (1 - r)).toFixed(1)}px) scale(${r.toFixed(4)})`;
}

/**
 * Write one frame to the DOM — but only the values that actually changed.
 *
 * The loop runs whenever Graph Mode is open, and these variables drive the
 * cockpit's tilt, which sits on panels carrying a 12px `backdrop-filter`.
 * Writing a property re-invalidates style for its subtree whether or not the
 * value differs, so writing all fourteen every frame kept Chrome recomputing
 * style and recompositing those blurred panels at 60Hz on a map that was
 * standing still. Each write is now compared against what was last written,
 * so a settled frame touches nothing.
 */
function paint(live: StageLive, world: HTMLElement | null, twin: HTMLElement | null, twinInner: HTMLElement | null) {
  const was = live.painted;
  const put = (el: HTMLElement | null, key: string, value: string) => {
    if (!el || was[key] === value) return;
    was[key] = value;
    el.style.transform = value;
  };
  put(world, "world", worldTransform(live.view));
  put(twin, "twin", overlayTransform(live.view));
  put(twinInner, "twinInner", twinInnerTransform(live));
  const vals: Record<string, string> = {
    "--px": live.hud.x.toFixed(2),
    "--py": live.hud.y.toFixed(2),
    "--pz": live.hud.z.toFixed(2),
    "--rx": live.hud.rx.toFixed(2),
    "--ry": live.hud.ry.toFixed(2),
    "--gx": `${(-live.ptr.x * 30).toFixed(1)}px`,
  };
  for (const key of PANES) vals[`--h-${key}`] = live.hover[key].toFixed(3);
  tiltNow = vals;
  for (const [el, target] of tiltTargets) writeTilt(el, target, vals);
}

export function useStage(opts: StageOptions) {
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const worldRef = React.useRef<HTMLDivElement | null>(null);
  const twinRef = React.useRef<HTMLDivElement | null>(null);
  const twinInnerRef = React.useRef<HTMLDivElement | null>(null);
  const lassoRef = React.useRef<SVGPathElement | null>(null);

  const live = React.useRef<StageLive>(initialLive(opts.reduced || !!opts.startFlat));
  const frames = React.useRef(new Set<FrameFn>());
  const drag = React.useRef<Drag | null>(null);
  const hovered = React.useRef<PaneKey | null>(null);
  const options = React.useRef(opts);
  React.useEffect(() => {
    options.current = opts;
  });

  const [zoom, setZoom] = React.useState<Zoom>({ s: OPEN_ZOOM, lean: 0 });
  const [off, setOff] = React.useState<Pt>({ x: 0, y: 0 });
  const [panning, setPanning] = React.useState(false);
  const drawn = React.useRef<Zoom>({ s: OPEN_ZOOM, lean: 0 });

  // The map has now been rendered at `zoom`: the twin layer's make-up scale
  // changes in the same commit, so its labels never jump a frame ahead.
  React.useLayoutEffect(() => {
    live.current.shown = zoom;
    paint(live.current, worldRef.current, twinRef.current, twinInnerRef.current);
  }, [zoom]);

  // The window: the stage is a fixed 1440×900 box centred in it.
  React.useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const measure = () => {
      const w = el.clientWidth || 1440;
      const h = el.clientHeight || 900;
      const next = stageOffset(w, h);
      live.current.size = { w, h };
      live.current.off = next;
      setOff((cur) => (cur.x === next.x && cur.y === next.y ? cur : next));
    };
    measure();
    // The opening view is on the map before the browser first draws it: the
    // loop's first frame comes a frame late, and the map would show unzoomed.
    paint(live.current, worldRef.current, twinRef.current, twinInnerRef.current);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The loop.
  React.useEffect(() => {
    let raf = 0;
    let last = 0;
    const step = (now: number) => {
      raf = window.requestAnimationFrame(step);
      const dt = heldDt(last ? (now - last) / 1000 : 0);
      last = now;
      const k = frameK(dt);
      const L = live.current;
      const { reduced, flat } = options.current;
      if (reduced) {
        L.view = { ...viewTarget(L.cam), rx: 0, ry: 0 };
        L.lean = stepLean(L.lean, L.view.s, 1e3);
      } else {
        // The clock drives the links' travelling pulses; nothing moves on it
        // under reduced motion, so it stands still there.
        L.t += Math.min(0.05, dt);
        L.view = stepView(L.view, L.cam, L.ptr, k, drag.current?.kind === "pan" && drag.current.moved, flat);
        L.lean = stepLean(L.lean, L.view.s, k);
        L.hud = stepHud(L.hud, L.view, L.ptr, k);
        for (const key of PANES) L.hover[key] = stepHover(L.hover[key], hovered.current === key, k);
      }
      paint(L, worldRef.current, twinRef.current, twinInnerRef.current);
      const next = zoomToDraw(L.view.s, L.lean, L.cam.s, drawn.current);
      if (next) {
        drawn.current = next;
        setZoom(next);
      }
      for (const fn of frames.current) fn(L, k);
    };
    const start = () => {
      if (raf || document.hidden) return;
      last = 0;
      raf = window.requestAnimationFrame(step);
    };
    const stop = () => {
      window.cancelAnimationFrame(raf);
      raf = 0;
    };
    const onVisibility = () => (document.hidden ? stop() : start());
    document.addEventListener("visibilitychange", onVisibility);
    start();
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      stop();
    };
  }, []);

  // No render: the loop eases the view toward it, and the toolbar's readout
  // reads it on a frame.
  const setCam = React.useCallback((next: Cam) => {
    live.current.cam = next;
  }, []);

  const fly = React.useCallback((x: number, y: number, s: number | null = null) => {
    setCam(flyCam(live.current.cam, x, y, s, options.current.bounds));
  }, [setCam]);

  /** Frame a set of concepts (world points with their drawn radius), clear of Clov. */
  const frameOn = React.useCallback((items: { x: number; y: number; r: number }[]) => {
    if (!items.length) return;
    setCam(frameCam(ringOf(items, live.current.view.s), live.current.cam, options.current.bounds));
  }, [setCam]);

  const zoomBy = React.useCallback((f: number, at?: Pt) => {
    setCam(zoomCam(live.current.cam, f, options.current.bounds, at));
  }, [setCam]);

  const fit = React.useCallback(() => fly(CX, CY, OPEN_ZOOM), [fly]);

  const onFrame = React.useCallback((fn: FrameFn) => {
    frames.current.add(fn);
    return () => {
      frames.current.delete(fn);
    };
  }, []);

  const local = React.useCallback((e: { clientX: number; clientY: number }): Pt => {
    const rect = rootRef.current?.getBoundingClientRect() ?? { left: 0, top: 0 };
    return toLocal(e.clientX, e.clientY, rect, live.current.off);
  }, []);

  // Wheel zoom about the cursor. Not passive: the page must not scroll under it.
  React.useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      // A panel's own scrolling list keeps its wheel.
      if ((e.target as Element | null)?.closest?.("[data-gm-scroll]")) return;
      e.preventDefault();
      zoomBy(wheelFactor(e.deltaY), local(e));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [zoomBy, local]);

  const drawLasso = (pts: Pt[] | null) => {
    const path = lassoRef.current;
    if (!path) return;
    path.setAttribute("d", pts && pts.length > 1 ? `M${pts.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join("L")}Z` : "M0,0");
    path.style.opacity = pts ? "1" : "0";
  };

  const onWorldDown = React.useCallback((e: React.PointerEvent<HTMLElement>) => {
    if (e.button !== 0 || (e.target as Element).closest("button")) return;
    const p = local(e);
    if (options.current.lasso) {
      drag.current = { kind: "lasso", pts: [p] };
      drawLasso([p]);
    } else {
      drag.current = { kind: "pan", p0: p, c0: { x: live.current.cam.x, y: live.current.cam.y }, moved: false };
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // A synthetic pointer (tests) has nothing to capture.
    }
  }, [local]);

  const onMove = React.useCallback((e: React.PointerEvent<HTMLElement>) => {
    const p = local(e);
    live.current.ptr = pointerNorm(p, live.current.off);
    const d = drag.current;
    if (!d) return;
    if (d.kind === "lasso") {
      const q = d.pts[d.pts.length - 1];
      if (Math.hypot(p.x - q.x, p.y - q.y) > 5) {
        d.pts.push(p);
        drawLasso(d.pts);
      }
      return;
    }
    const dx = p.x - d.p0.x;
    const dy = p.y - d.p0.y;
    if (!d.moved && Math.hypot(dx, dy) > 4) {
      d.moved = true;
      setPanning(true);
    }
    if (d.moved) setCam(panBy(d.c0, live.current.cam, dx, dy, options.current.bounds));
  }, [local, setCam]);

  const onUp = React.useCallback(() => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (d.kind === "lasso") {
      drawLasso(null);
      options.current.onLasso(d.pts);
      return;
    }
    setPanning(false);
    if (!d.moved) options.current.onTap(d.p0);
  }, []);

  const hoverPane = React.useCallback((key: PaneKey | null) => {
    hovered.current = key;
  }, []);

  // The elements the loop writes to, handed out as callback refs (stable for
  // the life of the screen), and the live state behind a getter: both are
  // read on events and frames, never in render.
  const bind = React.useMemo(() => ({
    root: (el: HTMLDivElement | null) => {
      rootRef.current = el;
    },
    world: (el: HTMLDivElement | null) => {
      worldRef.current = el;
    },
    twin: (el: HTMLDivElement | null) => {
      twinRef.current = el;
    },
    twinInner: (el: HTMLDivElement | null) => {
      twinInnerRef.current = el;
    },
    lasso: (el: SVGPathElement | null) => {
      lassoRef.current = el;
    },
  }), []);
  const getLive = React.useCallback(() => live.current, []);
  const getRoot = React.useCallback(() => rootRef.current, []);

  // One object while nothing in it changes, so a consumer can depend on it.
  return React.useMemo(() => ({
    bind, getLive, getRoot,
    zoom, off, panning,
    fly, frameOn, zoomBy, fit, onFrame, hoverPane,
    onWorldDown, onMove, onUp,
  }), [bind, getLive, getRoot, zoom, off, panning, fly, frameOn, zoomBy, fit, onFrame, hoverPane, onWorldDown, onMove, onUp]);
}

export type Stage = ReturnType<typeof useStage>;

/** A world point → where it shows in the stage box, through the tilt. */
export function onScreen(live: StageLive, p: Pt): Pt {
  return project(toScreen(p, live.view), live.view);
}

/** A local point → the world point under it (ignoring the tilt, as the prototype does). */
export function inWorld(live: StageLive, p: Pt): Pt {
  return toWorld(p, live.view);
}
