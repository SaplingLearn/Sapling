/**
 * What one node on the map looks like at the current zoom and scene: its
 * size, colour, rings, tile, label and badge. Ported from the prototype's
 * `renderVals` (build spec U5, U6, M16–M18, M22, M23). Pure numbers and
 * strings: the canvas only places them.
 *
 * Sizes are world units (the world layer is scaled by the zoom), so anything
 * that must keep a fixed size on screen is divided by the zoom here.
 */
import type { GraphNode } from "@/lib/data";
import { masteryFillFor, opacityFor, shadeFor, truncateLabel } from "@/lib/graph/nodeStyle";
import { sizeAt, textScale, tileOffset, type Pt } from "./camera";
import type { MapConcept } from "./mapModel";
import { pct } from "./model";
import { labelOpacity, motionFor, visOf, type Motion, type Scene, type SceneNode } from "./scene";
import { blobPath } from "./shape";
import { isOnMap, type Stage } from "./status";

export type BadgeTone = "ready" | "exam" | "quiet" | "bridges";
export type Badge = { text: string; tone: BadgeTone };

export type LookCtx = {
  s: number;
  lean: number;
  mastery: boolean;
  scene: Scene;
  hoverId: string | null;
  /** Concepts named in full: the hovered one, a pointed-at row's, Clov's single subject. */
  near: ReadonlySet<string>;
  stages: ReadonlyMap<string, Stage>;
  /** Off while this screen's own read is in flight: no status it cannot stand behind. */
  showTiles: boolean;
  /** A concept's mastery as drawn: today's, or eased toward the exam-day forecast (M22). */
  belief: (c: MapConcept) => number;
  /** Each course's badge under the open lens (U6). */
  badges: ReadonlyMap<string, Badge>;
  courseName: (courseId: string) => string;
  concepts: ReadonlyMap<string, MapConcept>;
};

export type Look = {
  id: string;
  hub: boolean;
  courseId: string;
  x: number;
  y: number;
  /** How lit, 0..1. */
  vis: number;
  /** Drawn radius, world units; ×zoom for screen px. */
  r: number;
  /** Crossing from the dashboard only: this frame's size against `r`. */
  grow?: number;
  d: string;
  fill: string;
  fillOpacity: number;
  strokeOpacity: number;
  strokeWidth: number;
  filter: string | null;
  /** Today's size as a dashed ring while the exam forecast shrinks it. */
  ghost: number | null;
  /** Circled, or pretend-mastered. */
  selected: boolean;
  /** Ring line width that stays readable at any zoom. */
  line: number;
  motion: Motion;
  tile: { stage: Stage; x: number; y: number; k: number; hovered: boolean } | null;
  /** Half the hit area's side. */
  hit: number;
  name: string;
  label: string;
  labelTop: number;
  fontSize: number;
  labelOpacity: number;
  bold: boolean;
  badge: (Badge & { fontSize: number; top: number; padY: number; padX: number }) | null;
};

/** The greying of a concept that loses ground before the exam (M22). */
const lossFilter = (loss: number) => `grayscale(${Math.min(0.85, loss * 6).toFixed(2)})`;
const FADE_FILTER = "grayscale(.75) brightness(1.05)";
/** A forecast this far under today's mastery draws the ghost ring. */
const GHOST_LOSS = 0.03;

function hubLook(n: GraphNode, at: Pt, ctx: LookCtx): Look {
  const { s, lean } = ctx;
  const r = sizeAt(true, 0, s, lean);
  const fontSize = ((14 - lean * 2) * textScale(s)) / s;
  const courseId = n.course_id || n.id;
  const badge = ctx.scene.trace || ctx.scene.circled ? null : ctx.badges.get(courseId) ?? null;
  const label = ctx.courseName(courseId);
  return {
    id: n.id, hub: true, courseId, x: at.x, y: at.y,
    vis: visOf(ctx.scene, { id: n.id, hub: true, courseId, concept: null, stage: null }),
    r, d: blobPath(n.id, r), fill: n.color, fillOpacity: 1, strokeOpacity: 0.4, strokeWidth: 2.5 * (1 - lean * 0.7),
    filter: null, ghost: null, selected: false, line: Math.max(1.4, 1.8 / s), motion: "", tile: null,
    hit: Math.max(r + 6, 9 / s), name: label, label, labelTop: r + 5 / s, fontSize, labelOpacity: 1, bold: true,
    badge: badge && { ...badge, fontSize: (11 * textScale(s)) / s, top: r + 5 / s + fontSize * 1.5, padY: 2 / s, padX: 7 / s },
  };
}

function conceptLook(n: GraphNode, c: MapConcept, at: Pt, ctx: LookCtx): Look {
  const { s, lean, scene } = ctx;
  const stage = ctx.stages.get(c.id) ?? c.stage;
  const node: SceneNode = { id: c.id, hub: false, courseId: c.courseId, concept: c, stage };
  const b = ctx.belief(c);
  const r = sizeAt(false, b, s, lean);
  const near = ctx.near.has(c.id);
  const risk = !!scene.exam?.covered.has(c.id) && c.p - b >= GHOST_LOSS;
  const motion = motionFor(scene, node, ctx.hoverId);
  const picked = !!scene.whatIf?.picked.has(c.id);
  const inHover = !!scene.hover && (scene.hover.id === c.id || scene.hover.up.has(c.id) || scene.hover.down.has(c.id));
  const off = tileOffset(r * s, lean) / s;
  return {
    id: c.id, hub: false, courseId: c.courseId, x: at.x, y: at.y,
    vis: visOf(scene, node),
    r, d: blobPath(c.id, r),
    fill: ctx.mastery ? masteryFillFor(n) : shadeFor(n.color, n.id),
    fillOpacity: ctx.mastery ? 1 : opacityFor(n.mastery_tier),
    strokeOpacity: near ? 0.95 : 0.4,
    strokeWidth: (near ? 2.5 : 1.5) * (1 - lean * 0.7),
    filter: motion === "fade" ? FADE_FILTER : risk ? lossFilter(c.p - b) : null,
    ghost: risk ? 2 * sizeAt(false, c.p, s, lean) + 6 : null,
    selected: picked || !!scene.circled?.has(c.id),
    line: Math.max(1.4, 1.8 / s),
    motion,
    tile: ctx.showTiles && !picked && isOnMap(stage)
      ? { stage, x: off, y: -off, k: (1 - lean * 0.3) / s, hovered: near }
      : null,
    hit: Math.max(r + 6, 9 / s),
    name: `${c.name}, ${pct(b)}%`,
    label: truncateLabel(c.name),
    labelTop: r + 3 / s,
    fontSize: (10.5 * textScale(s)) / s,
    labelOpacity: labelOpacity(c, s, lean, near, inHover),
    bold: near,
    badge: null,
  };
}

/** Every node's look, in draw order. A node the layout did not place is left out. */
export function looksFor(nodes: GraphNode[], pos: ReadonlyMap<string, Pt>, ctx: LookCtx): Look[] {
  const out: Look[] = [];
  for (const n of nodes) {
    const at = pos.get(n.id);
    if (!at) continue;
    if (n.is_subject_root) {
      out.push(hubLook(n, at, ctx));
      continue;
    }
    const c = ctx.concepts.get(n.id);
    if (c) out.push(conceptLook(n, c, at, ctx));
  }
  return out;
}

/** Where a concept's short label sits beside it, in screen px from its centre (M24). */
export function whisperOffset(screenRadius: number, s: number, lean: number): Pt {
  const ts = textScale(s);
  return {
    x: Math.max(screenRadius + 5, tileOffset(screenRadius, lean) + 10 * (1 - lean * 0.3) + 4),
    y: -screenRadius - 12 * ts,
  };
}
