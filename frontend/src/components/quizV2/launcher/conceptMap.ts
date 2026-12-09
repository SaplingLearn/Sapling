/**
 * Where the quiz home's concept map puts each concept.
 *
 * The map is a still picture, not the Tree: no simulation runs on screen and
 * nothing moves when the selection changes, so a student can watch which
 * nodes light up. The layout is computed once per course, here, by running
 * d3-force to rest off screen from fixed starting points. The same course
 * always draws the same way, because nothing in it is random.
 *
 * Concepts of one unit start together round their unit's spot on an
 * ellipse and are pulled back towards it, so an exam's concepts (which
 * usually share units) light up as a region rather than a scatter.
 */

import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  forceX,
  forceY,
  type SimulationNodeDatum,
} from "d3-force";

import type { GraphEdge } from "@/lib/types";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { shelves } from "./launcherModel";

/** The map's own coordinate space; the SVG scales it to its box. */
export const MAP_WIDTH = 400;
export const MAP_HEIGHT = 420;
/** Room kept round the drawing for captions, which run wider than a node. */
const PAD_X = 64;
const PAD_Y = 34;
/** Past this many concepts only the lit ones are captioned: forty labels
 *  in one box is a smudge. */
export const LABEL_ALL_UP_TO = 16;
const TICKS = 300;

export interface MapPoint {
  id: string;
  x: number;
  y: number;
}

export interface MapLink {
  source: string;
  target: string;
}

export interface ConceptLayout {
  points: MapPoint[];
  links: MapLink[];
}

interface Body extends SimulationNodeDatum {
  id: string;
  unit: number;
}

/**
 * The links between this course's concepts, once each, from the student's
 * graph. A link to a concept the map does not draw is dropped.
 */
export function linksAmong(tiles: readonly QuizV2ConceptTile[], edges: readonly GraphEdge[]): MapLink[] {
  const ids = new Set(tiles.map((t) => t.concept_id));
  const seen = new Set<string>();
  const out: MapLink[] = [];
  for (const edge of edges) {
    const a = String(edge.source);
    const b = String(edge.target);
    if (a === b || !ids.has(a) || !ids.has(b)) continue;
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ source: a, target: b });
  }
  return out;
}

/** A unit's home: evenly round an ellipse, the first at the top left. */
function unitHome(index: number, count: number): [number, number] {
  if (count <= 1) return [MAP_WIDTH / 2, MAP_HEIGHT / 2];
  const angle = -Math.PI * 0.75 + (index / count) * Math.PI * 2;
  return [MAP_WIDTH / 2 + Math.cos(angle) * 110, MAP_HEIGHT / 2 + Math.sin(angle) * 120];
}

/** The layout for a course: a point per concept and the links among them. */
export function layoutConcepts(
  tiles: readonly QuizV2ConceptTile[],
  edges: readonly GraphEdge[],
): ConceptLayout {
  const links = linksAmong(tiles, edges);
  if (tiles.length === 0) return { points: [], links };

  const groups = shelves([...tiles]);
  const homes = groups.map((_, i) => unitHome(i, groups.length));
  const bodies: Body[] = [];
  groups.forEach((group, g) => {
    const [hx, hy] = homes[g];
    group.tiles.forEach((tile, i) => {
      // A small ring round the unit's home, so no two start on one spot
      // (d3 would then nudge them at random).
      const a = (i / Math.max(1, group.tiles.length)) * Math.PI * 2;
      const r = group.tiles.length === 1 ? 0 : 18 + group.tiles.length * 2;
      bodies.push({ id: tile.concept_id, unit: g, x: hx + Math.cos(a) * r, y: hy + Math.sin(a) * r });
    });
  });

  const crowd = Math.max(0.55, Math.min(1, 14 / tiles.length));
  const sim = forceSimulation<Body>(bodies)
    .force(
      "link",
      forceLink<Body, { source: string; target: string }>(links.map((l) => ({ ...l })))
        .id((b) => b.id)
        .distance(66 * crowd)
        .strength(0.35),
    )
    .force("charge", forceManyBody<Body>().strength(-230 * crowd))
    .force("collide", forceCollide<Body>(34 * crowd))
    .force("x", forceX<Body>((b) => homes[b.unit][0]).strength(0.09))
    .force("y", forceY<Body>((b) => homes[b.unit][1]).strength(0.09))
    .stop();
  for (let i = 0; i < TICKS; i++) sim.tick();

  return { points: fitted(bodies), links };
}

/** The resting points, scaled into the map's box with room for captions.
 *  Never enlarged past twice the simulation's size: a three-concept course
 *  should sit in the middle, not be flung to the corners. */
function fitted(bodies: Body[]): MapPoint[] {
  const xs = bodies.map((b) => b.x ?? 0);
  const ys = bodies.map((b) => b.y ?? 0);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const spanX = Math.max(1, Math.max(...xs) - minX);
  const spanY = Math.max(1, Math.max(...ys) - minY);
  const scale = Math.min((MAP_WIDTH - PAD_X * 2) / spanX, (MAP_HEIGHT - PAD_Y * 2) / spanY, 2);
  const offX = (MAP_WIDTH - spanX * scale) / 2;
  const offY = (MAP_HEIGHT - spanY * scale) / 2;
  return bodies.map((b) => ({
    id: b.id,
    x: Math.round(offX + ((b.x ?? 0) - minX) * scale),
    y: Math.round(offY + ((b.y ?? 0) - minY) * scale),
  }));
}
