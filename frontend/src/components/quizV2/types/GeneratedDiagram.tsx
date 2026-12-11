"use client";

/**
 * Drawing a model-written diagram (Phase 3 step 8; spec §4.16 step 2).
 *
 * The backend hands us a TYPED SPEC — shapes with numeric geometry and
 * design-token colour names — and this turns it into React SVG elements.
 *
 * **This file is the security argument for the `label` type.** A model
 * writes the spec, so everything here is written as if the spec were
 * hostile, because one day it might be:
 *
 * - every element is a real React element, so nothing goes through
 *   `dangerouslySetInnerHTML` and no string the model wrote is ever parsed
 *   as markup;
 * - shape kinds are allow-listed, so a kind we do not know draws NOTHING
 *   rather than falling through to something that renders;
 * - colours are token names mapped to a fixed table, so a model cannot name
 *   a colour, a `url()`, or anything else that fetches;
 * - path data is re-validated here against M/L/Q/C/Z and numbers, even
 *   though the backend already checked it. Two checks because this is the
 *   one that runs in the browser, and a path is the only field with enough
 *   grammar to hide something in.
 *
 * The backend's checks (`services/quiz_v2/types/label.py`, `diagrams.py`)
 * are the first line and the better one — they refuse the item before a
 * student ever sees it. This is the second, and it assumes the first failed.
 *
 * **An empty box is never drawn.** `parseDiagram` keeps only the shapes this
 * file can actually draw (`drawable`), and answers `null` when none is left;
 * the `label` question then shows its slots with a note instead of a blank
 * rectangle with pins on it.
 *
 * The figure fills the width of its box at its own aspect ratio, strokes
 * keep their width at every size, and whatever is laid over it (the pins) is
 * ordinary HTML placed by percentage (`placeOn`), so a pin is the same size
 * on a phone as on a desktop however the drawing was scaled.
 *
 * **A pin says which part it names.** Each slot is anchored to one shape,
 * and a thin line is drawn from the slot to that shape (`leaderTo`). A pin
 * floating beside a drawing is a guess at which of three nearby parts it
 * means; the blind solve that verified the diagram was told the anchor, so
 * the student is shown it too.
 */

import React from "react";

import { asArray, asRecord } from "./contract";

/** Spec §4.16: the only shapes drawn. A kind outside this draws nothing. */
export const SHAPE_KINDS = ["rect", "ellipse", "polygon", "path", "line", "arrow"] as const;
export type ShapeKind = (typeof SHAPE_KINDS)[number];

/**
 * Token name → the class that paints it.
 *
 * A fixed table rather than interpolation: `fill-${token}` would let a model
 * name any class in the stylesheet, and `style={{fill: token}}` would let it
 * name any CSS value including `url(...)`.
 */
const FILL: Record<string, string> = {
  forest: "fill-accent",
  accent: "fill-accent",
  panel: "fill-bg-panel",
  border: "fill-border",
  ink: "fill-text",
  muted: "fill-text-muted",
  dim: "fill-text-dim",
  positive: "fill-accent",
  struggle: "fill-err",
  warn: "fill-err",
  info: "fill-accent",
  gold: "fill-accent",
  white: "fill-bg",
  none: "fill-none",
};

const STROKE: Record<string, string> = {
  forest: "stroke-accent",
  accent: "stroke-accent",
  panel: "stroke-bg-panel",
  border: "stroke-border",
  ink: "stroke-text",
  muted: "stroke-text-muted",
  dim: "stroke-text-dim",
  positive: "stroke-accent",
  struggle: "stroke-err",
  warn: "stroke-err",
  info: "stroke-accent",
  gold: "stroke-accent",
  white: "stroke-bg",
  none: "stroke-none",
};

/** Spec §4.16: M L Q C Z and numbers. No arcs, no relative commands. */
const SAFE_PATH = /^[MLQCZmlqcz0-9\s.,-]+$/;

export function isSafePath(d: unknown): d is string {
  if (typeof d !== "string" || d.length === 0 || d.length > 4000) return false;
  if (!SAFE_PATH.test(d)) return false;
  // Lower case is relative, which the spec excludes; checking the regex
  // alone would accept `m` because the character class has to allow the
  // letters somewhere.
  return !/[mlqcz]/.test(d);
}

export interface Shape {
  id: string;
  kind: ShapeKind;
  geometry: number[];
  d?: string | null;
  fill_token?: string | null;
  stroke_token?: string | null;
}

export interface Slot {
  id: string;
  x: number;
  y: number;
  /** The id of the shape this slot names, when the spec says. */
  anchor?: string;
}

export interface DiagramSpec {
  viewbox: [number, number];
  shapes: Shape[];
  slots: Slot[];
}

function numbers(value: unknown, count: number): number[] | null {
  const list = asArray(value).map((n) => Number(n));
  if (list.length < count || list.some((n) => !Number.isFinite(n))) return null;
  return list;
}

function paint(shape: Shape): { fill: string; stroke: string } {
  // An unknown token falls to `none`, never to an interpolated class and
  // never to the model's own string.
  return {
    fill: FILL[shape.fill_token ?? "none"] ?? "fill-none",
    stroke: STROKE[shape.stroke_token ?? "ink"] ?? "stroke-text",
  };
}

/**
 * Whether anything would be drawn for this shape.
 *
 * The twin of the backend's `types/label.py::undrawable`: enough numbers
 * for its kind, a size, a path that passes the grammar, and at least one of
 * fill and stroke. `DrawnShape` draws exactly the shapes this accepts.
 */
export function drawable(shape: Shape): boolean {
  const { fill, stroke } = paint(shape);
  const stroked = stroke !== "stroke-none";
  if (!stroked && fill === "fill-none") return false;
  const g = shape.geometry;
  switch (shape.kind) {
    case "rect":
    case "ellipse":
      return g.length >= 4 && g[2] > 0 && g[3] > 0;
    case "line":
    case "arrow":
      // A line has no inside to fill: without a stroke there is nothing.
      return stroked && g.length >= 4 && (g[0] !== g[2] || g[1] !== g[3]);
    case "polygon":
      return g.length >= 6 && g.length % 2 === 0;
    case "path":
      return isSafePath(shape.d) && /^\s*M/.test(shape.d) && /[LQCZ]/.test(shape.d);
    default:
      return false;
  }
}

export function parseDiagram(value: unknown): DiagramSpec | null {
  const record = asRecord(value);
  const viewbox = numbers(record.viewbox, 2);
  if (!viewbox || viewbox[0] <= 0 || viewbox[1] <= 0) return null;

  const shapes: Shape[] = [];
  for (const raw of asArray(record.shapes)) {
    const row = asRecord(raw);
    const kind = String(row.kind ?? "");
    if (!SHAPE_KINDS.includes(kind as ShapeKind)) continue;
    const geometry = asArray(row.geometry).map((n) => Number(n));
    const shape: Shape = {
      id: String(row.id ?? ""),
      kind: kind as ShapeKind,
      // One number that is not a number spoils the shape: dropping it would
      // shift every coordinate after it.
      geometry: geometry.every(Number.isFinite) ? geometry : [],
      d: typeof row.d === "string" ? row.d : null,
      fill_token: typeof row.fill_token === "string" ? row.fill_token : null,
      stroke_token: typeof row.stroke_token === "string" ? row.stroke_token : null,
    };
    if (drawable(shape)) shapes.push(shape);
  }
  // Nothing to draw is not a diagram: the caller says so rather than
  // showing an empty frame.
  if (shapes.length === 0) return null;

  const slots: Slot[] = asArray(record.slots)
    .map((raw): Slot | null => {
      const row = asRecord(raw);
      const x = Number(row.x);
      const y = Number(row.y);
      return Number.isFinite(x) && Number.isFinite(y)
        ? {
            id: String(row.id ?? ""),
            x,
            y,
            anchor: typeof row.anchor_shape_id === "string" ? row.anchor_shape_id : undefined,
          }
        : null;
    })
    .filter((s): s is Slot => s !== null && s.id !== "");

  return { viewbox: [viewbox[0], viewbox[1]], shapes, slots };
}

function DrawnShape({ shape }: { shape: Shape }) {
  const { fill, stroke } = paint(shape);
  const className = `${fill} ${stroke}`;
  // The stroke keeps its width whatever the figure is scaled to: a line
  // drawn in the diagram's own units thins to a hair on a phone.
  const common = { className, strokeWidth: 1.5, vectorEffect: "non-scaling-stroke" } as const;

  switch (shape.kind) {
    case "rect": {
      const g = numbers(shape.geometry, 4);
      return g ? <rect {...common} x={g[0]} y={g[1]} width={Math.max(0, g[2])} height={Math.max(0, g[3])} /> : null;
    }
    case "ellipse": {
      const g = numbers(shape.geometry, 4);
      return g ? <ellipse {...common} cx={g[0]} cy={g[1]} rx={Math.max(0, g[2])} ry={Math.max(0, g[3])} /> : null;
    }
    case "line":
    case "arrow": {
      const g = numbers(shape.geometry, 4);
      if (!g) return null;
      return (
        <line
          {...common}
          x1={g[0]}
          y1={g[1]}
          x2={g[2]}
          y2={g[3]}
          markerEnd={shape.kind === "arrow" ? "url(#quiz-v2-arrow)" : undefined}
        />
      );
    }
    case "polygon": {
      const g = numbers(shape.geometry, 6);
      if (!g || g.length % 2 !== 0) return null;
      const points = [];
      for (let i = 0; i < g.length; i += 2) points.push(`${g[i]},${g[i + 1]}`);
      return <polygon {...common} points={points.join(" ")} />;
    }
    case "path":
      // The one field with enough grammar to hide something in, so it is
      // checked again here rather than trusted from the backend.
      return isSafePath(shape.d) ? <path {...common} d={shape.d} /> : null;
    default:
      // Unreachable: the kind was allow-listed at parse. Present so a new
      // kind added to the enum and forgotten here draws nothing rather than
      // whatever the fallthrough would have been.
      return null;
  }
}

type Point = [number, number];

/** The point of segment a–b nearest to p. */
function nearestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / length));
  return [a[0] + t * dx, a[1] + t * dy];
}

function nearestOnOutline(p: Point, points: Point[], closed: boolean): Point | null {
  let best: Point | null = null;
  let bestGap = Infinity;
  const last = closed ? points.length : points.length - 1;
  for (let i = 0; i < last; i += 1) {
    const q = nearestOnSegment(p, points[i], points[(i + 1) % points.length]);
    const gap = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (gap < bestGap) [best, bestGap] = [q, gap];
  }
  return best;
}

function inside(p: Point, points: Point[]): boolean {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i, i += 1) {
    const [xi, yi] = points[i];
    const [xj, yj] = points[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

function pairs(list: number[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < list.length; i += 2) out.push([list[i], list[i + 1]]);
  return out;
}

/**
 * Where a pin's line ends: the point of `shape` nearest to (x, y), or
 * `null` when the point is already on the shape and needs no line.
 *
 * A path is followed through its points, control points included: near
 * enough for a pointer, and no curve is evaluated from a model's string.
 */
export function leaderTo(shape: Shape, x: number, y: number): Point | null {
  if (!drawable(shape)) return null;
  const p: Point = [x, y];
  const g = shape.geometry;
  switch (shape.kind) {
    case "rect": {
      const q: Point = [Math.min(g[0] + g[2], Math.max(g[0], x)), Math.min(g[1] + g[3], Math.max(g[1], y))];
      return q[0] === x && q[1] === y ? null : q;
    }
    case "ellipse": {
      const dx = (x - g[0]) / g[2];
      const dy = (y - g[1]) / g[3];
      const reach = Math.hypot(dx, dy);
      return reach <= 1 ? null : [g[0] + (dx / reach) * g[2], g[1] + (dy / reach) * g[3]];
    }
    case "line":
    case "arrow":
      return nearestOnSegment(p, [g[0], g[1]], [g[2], g[3]]);
    case "polygon": {
      const points = pairs(g);
      return inside(p, points) ? null : nearestOnOutline(p, points, true);
    }
    case "path": {
      const points = pairs((shape.d?.match(/-?\d*\.?\d+/g) ?? []).map(Number));
      return points.length > 1 ? nearestOnOutline(p, points, false) : (points[0] ?? null);
    }
    default:
      return null;
  }
}

/** The lines from the pins to the parts they name. */
function Leaders({ spec }: { spec: DiagramSpec }) {
  const byId = new Map(spec.shapes.map((shape) => [shape.id, shape]));
  return (
    <>
      {spec.slots.map((slot) => {
        const shape = slot.anchor ? byId.get(slot.anchor) : undefined;
        const end = shape ? leaderTo(shape, slot.x, slot.y) : null;
        if (!end) return null;
        return (
          <line
            key={slot.id}
            className="stroke-text-dim"
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
            x1={slot.x}
            y1={slot.y}
            x2={end[0]}
            y2={end[1]}
            data-testid={`quiz-v2-leader-${slot.id}`}
          />
        );
      })}
    </>
  );
}

/** Spec §4.16: what the student is told about a diagram we drew. */
export const AI_DRAWN_LABEL = "AI-drawn diagram (simplified)";

/** Where a point of the diagram sits on the drawn figure, for whatever is
 *  laid over it. A point outside the diagram is held at its edge. */
export function placeOn(spec: DiagramSpec, x: number, y: number): { left: string; top: string } {
  const share = (value: number, size: number) => `${Math.min(100, Math.max(0, (value / size) * 100))}%`;
  return { left: share(x, spec.viewbox[0]), top: share(y, spec.viewbox[1]) };
}

export function GeneratedDiagram({
  spec,
  children,
  describedBy,
}: {
  spec: DiagramSpec;
  /** What is laid over the diagram (the `label` question's pins): HTML,
   *  placed with `placeOn`. */
  children?: React.ReactNode;
  describedBy?: string;
}) {
  const [width, height] = spec.viewbox;
  return (
    // The frame has the diagram's own shape, so the drawing fills it edge
    // to edge and a percentage of the frame is a point of the diagram.
    <div className="relative w-full" style={{ aspectRatio: `${width} / ${height}` }}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="block size-full"
        role="img"
        aria-describedby={describedBy}
        aria-label={AI_DRAWN_LABEL}
        data-testid="quiz-v2-generated-diagram"
      >
        <defs>
          <marker
            id="quiz-v2-arrow"
            viewBox="0 0 8 8"
            refX="7"
            refY="4"
            markerWidth="5"
            markerHeight="5"
            orient="auto"
          >
            <path d="M0 0 L8 4 L0 8 Z" className="fill-text" />
          </marker>
        </defs>
        {spec.shapes.map((shape, i) => (
          <DrawnShape key={`${shape.id}-${i}`} shape={shape} />
        ))}
        <Leaders spec={spec} />
      </svg>
      {children}
    </div>
  );
}
