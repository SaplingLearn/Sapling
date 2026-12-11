"use client";

/**
 * The morph between the dashboard's graph and Graph Mode's map (build spec
 * "The transition", U20, M37), run by the stage's own frame loop.
 *
 * Going in, the dashboard's drawing (a copy, `lib/graphMode/handoff.ts`) is on
 * screen exactly as it was; each frame every node, in both looks, sits at
 * `lerp(dashboard place, Graph Mode place, p)`, the dashboard's look fades by
 * `1 − p` and Graph Mode's fades in by `p`. Exit plays the same run backwards
 * and changes the page near its end. The maths is `lib/graphMode/transition.ts`.
 */
import React from "react";
import type { HandOff } from "@/lib/graph/lastGraph";
import { project, toScreen, toWorld, unproject, type Pt } from "@/lib/graphMode/camera";
import { dashboardLayer, handBack, moveDrawing, type Place } from "@/lib/graphMode/handoff";
import type { Look } from "@/lib/graphMode/look";
import {
  SETTLED_AT, crossfade, graphModeness, lerpPt, radiusAt, sameWindow, shouldChangePage, stepProgress, stepSize,
  type Direction,
} from "@/lib/graphMode/transition";
import type { Stage, StageLive } from "./useStage";

/**
 * One frame of the way across, handed to each painter. The morph never goes
 * through React: a painter writes it straight to the DOM (as a pan does),
 * on top of what React drew for the map at rest, and puts that back when the
 * run ends (`null`).
 */
export type Frame = {
  /** World places for this frame (a concept the dashboard did not draw keeps its own). */
  pos: ReadonlyMap<string, Pt>;
  /** Each recorded concept's size this frame, against its own drawn radius. */
  grow: ReadonlyMap<string, number>;
  /** How much of Graph Mode shows, 0..1. */
  p: number;
};

export type Painter = (frame: Frame | null) => void;
/** Subscribe a painter; returns the unsubscribe. */
export type OnTravel = (fn: Painter) => () => void;

type Run = { dir: Direction; run: number; size: number; go: (() => void) | null };

type Options = {
  stage: Stage;
  /** Graph Mode's own places. */
  pos: ReadonlyMap<string, Pt>;
  handed: HandOff | null;
  /** Where the dashboard's drawing is shown. */
  getHost: () => HTMLElement | null;
  /** Exit has begun: the panels leave and the plane lies flat. */
  setLeaving: (on: boolean) => void;
};

/** One frame: every recorded node's place, in the window and in the world, and its size. */
function placesAt(h: HandOff, live: StageLive, pos: ReadonlyMap<string, Pt>, radii: ReadonlyMap<string, number>, p: number, size: number) {
  const places = new Map<string, Place>();
  const world = new Map<string, Pt>(pos);
  const grow = new Map<string, number>();
  for (const [id, rec] of h.nodes) {
    const home = pos.get(id);
    if (!home) continue;
    const there = project(toScreen(home, live.view), live.view);
    const at = lerpPt(rec, { x: there.x + live.off.x, y: there.y + live.off.y }, p);
    const gmR = (radii.get(id) ?? 0) * live.view.s;
    const r = gmR > 0 && rec.r > 0 ? radiusAt(rec.r, gmR, size) : 0;
    places.set(id, { x: at.x, y: at.y, grow: r ? r / rec.r : 1 });
    if (r) grow.set(id, r / gmR);
    world.set(id, toWorld(unproject({ x: at.x - live.off.x, y: at.y - live.off.y }, live.view), live.view));
  }
  return { places, world, grow };
}

export function useMorph({ stage, pos, handed, getHost, setLeaving }: Options) {
  // Which way the map is crossing, if it is: React hears of a run only when
  // it starts and when it ends. Before the first frame only the dashboard's
  // drawing shows.
  const [moving, setMoving] = React.useState<Direction | null>(handed ? "in" : null);
  const run = React.useRef<Run | null>(handed ? { dir: "in", run: 0, size: 0, go: null } : null);
  const places = React.useRef(pos);
  const radii = React.useRef<ReadonlyMap<string, number>>(new Map());
  const painters = React.useRef(new Set<Painter>());
  React.useEffect(() => {
    places.current = pos;
  }, [pos]);

  const onTravel: OnTravel = React.useCallback((fn: Painter) => {
    painters.current.add(fn);
    return () => {
      painters.current.delete(fn);
    };
  }, []);

  const { onFrame } = stage;
  React.useEffect(() => {
    if (!handed) return;
    const paint = (frame: Frame | null) => {
      for (const fn of painters.current) fn(frame);
    };
    return onFrame((live, k) => {
      const r = run.current;
      if (!r) return;
      r.run = stepProgress(r.run, k);
      r.size = stepSize(r.size, k);
      const p = graphModeness(r.dir, r.run);
      const size = graphModeness(r.dir, r.size);
      if (r.dir === "in" && r.run >= SETTLED_AT) {
        run.current = null;
        dashboardLayer(handed).remove();
        paint(null);
        setMoving(null);
        return;
      }
      if (r.go && shouldChangePage(r.dir, 0, r.run)) {
        // The page changes: the drawing goes back to its recorded places and
        // stays up, and this screen holds its last frame until it is gone.
        const go = r.go;
        run.current = null;
        handBack("morph", handed);
        go();
        return;
      }
      const at = placesAt(handed, live, places.current, radii.current, p, size);
      // The dashboard's drawing moves in the same frame as the map's own
      // concepts, so the two looks never part on the way.
      paint({ pos: at.world, grow: at.grow, p });
      moveDrawing(handed, at.places);
      dashboardLayer(handed).style.opacity = crossfade(p).dash.toFixed(3);
    });
  }, [handed, onFrame]);

  /** Graph Mode's sizes, as drawn (world units), for the size ease. */
  const sizes = React.useCallback((looks: readonly Look[]) => {
    radii.current = new Map(looks.map((l) => [l.id, l.r]));
  }, []);

  /**
   * Leave through the morph, calling `go` when the page should change.
   * False when there is nothing to morph back to (opened from a link, or the
   * window changed size since): the caller fades instead.
   */
  const leave = React.useCallback((go: () => void): boolean => {
    const host = getHost();
    if (!handed || !host || !sameWindow(handed.window, { w: window.innerWidth, h: window.innerHeight })) return false;
    const layer = dashboardLayer(handed);
    layer.style.opacity = "0";
    host.appendChild(layer);
    run.current = { dir: "out", run: 0, size: 0, go };
    setMoving("out");
    setLeaving(true);
    return true;
  }, [handed, getHost, setLeaving]);

  return { moving, sizes, leave, onTravel };
}
