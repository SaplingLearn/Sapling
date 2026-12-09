"use client";

/**
 * Sketch (spec §4.18).
 *
 * A board to draw on, and under it the shapes a student can name instead.
 * The line is a pointer drawing (a mouse, a finger or a stylus through one
 * path), or the shape is said as a choice, which is the keyboard path and is
 * graded as the same claim.
 *
 * The board is drawn in real pixels: it is as wide as the card and its
 * height follows from that, so its lines and its labels are the same size on
 * a phone as on a desktop. (A fixed 1000x300 canvas scaled to fit made the
 * axis label 4px tall at a phone's width.) What is stored does not depend on
 * the board's size: a drawn point is a fraction of the board, y up.
 *
 * - **checking and try again** (`locked`, no `result`): the board and the
 *   shapes stop responding; the line stays as drawn and nothing about the key
 *   shows;
 * - **final** (`result`): the model curve is laid over the student's line as a
 *   dashed stroke with its key points named, the shape the key names is
 *   marked, and the right shape is written under the board.
 *
 * The prototype's Eraser and Undo are not here: they need a draft of several
 * strokes, and what this type sends is one polyline (`strokes`) and a `shape`.
 */

import React from "react";

import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord } from "./contract";
import { EdgeBox, Instruction, Note, Reveal, TypeRoot } from "./shared";
import {
  FILL_TONE,
  STROKE_TONE,
  VerdictMark,
  answerTone,
  isFinal,
  partMark,
  verdictOfMark,
  type Verdict,
} from "./tone";

/**
 * The shapes a student can claim without drawing: the server's own three
 * (§4.18's `shape` key, `types/sketch.py`: `step|curve|line`), and no
 * others. A stated shape is right when it IS the key's, so a chip outside
 * that list is an answer the server refuses outright; "Rises" and "Falls"
 * used to be two of the four here and every press of either was a 400.
 * The labels name the shape and not a direction, because the key does not
 * carry one.
 */
export const SKETCH_SHAPES = [
  { value: "line", label: "A straight line" },
  { value: "step", label: "A step" },
  { value: "curve", label: "A curve" },
];

/** The board before it has been measured, and its height as a share of its
 *  width, held between a phone's and a desktop's. */
const BOARD_W = 640;
const BOARD_RATIO = 0.42;
const BOARD_MIN_H = 180;
const BOARD_MAX_H = 320;
/** The axes' inset from the board's edge, in px. Decoration only. */
const AXIS = 12;
const GRID = [0.25, 0.5, 0.75];

/** The board's size in px: the width of the element it fills. */
function useBoardSize() {
  const frameRef = React.useRef<HTMLDivElement>(null);
  const [width, setWidth] = React.useState(0);

  React.useEffect(() => {
    const frame = frameRef.current;
    if (!frame || typeof ResizeObserver === "undefined") return undefined;
    const observer = new ResizeObserver((entries) => {
      setWidth(Math.round(entries[0]?.contentRect.width ?? 0));
    });
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const w = width || BOARD_W;
  const h = Math.round(Math.min(BOARD_MAX_H, Math.max(BOARD_MIN_H, w * BOARD_RATIO)));
  return { frameRef, w, h };
}

interface KeyPoint {
  x: number;
  y: number;
  label: string;
}

function keyPointsOf(value: unknown): KeyPoint[] {
  return asArray(value)
    .map((p) => {
      const row = asRecord(p);
      return { x: Number(row.x), y: Number(row.y), label: typeof row.label === "string" ? row.label : "" };
    })
    .filter((p) => Number.isFinite(p.x) && Number.isFinite(p.y));
}

const POINT_GLYPH: Record<Verdict, string> = { right: "✓ ", wrong: "✕ ", part: "" };

/** The model curve and its named points, drawn only once the key is on
 *  screen. A point the grader marked says so: a check or a cross before its
 *  name, in the verdict's colour. */
function ModelCurve({
  points,
  at,
  parts,
}: {
  points: KeyPoint[];
  at: (point: number[]) => [number, number];
  parts: Record<string, boolean> | null | undefined;
}) {
  return (
    <>
      {points.length > 1 && (
        <polyline
          points={points.map((p) => at([p.x, p.y]).join(",")).join(" ")}
          className="stroke-info"
          fill="none"
          strokeWidth={2}
          strokeDasharray="6 5"
          data-testid="quiz-v2-sketch-model"
        />
      )}
      {points.map((p, i) => {
        const [cx, cy] = at([p.x, p.y]);
        // A label on the right half is written to the left of its point, so
        // the last one does not run off the board.
        const flip = p.x > 0.6;
        // The grader names a point by its label, or by where it is.
        const verdict = verdictOfMark(partMark(parts, p.label || `x=${p.x.toFixed(2)}`));
        return (
          <g key={i} data-state={verdict ?? undefined} data-testid={`quiz-v2-sketch-key-${i}`}>
            <circle
              cx={cx}
              cy={cy}
              r={5}
              className={verdict ? cn(FILL_TONE[verdict], STROKE_TONE[verdict]) : "fill-bg-panel stroke-info"}
              strokeWidth={2}
            />
            {p.label && (
              <text
                x={cx + (flip ? -10 : 10)}
                y={cy}
                textAnchor={flip ? "end" : "start"}
                dominantBaseline="central"
                className={cn("text-sm font-semibold", verdict ? FILL_TONE[verdict] : "fill-info")}
              >
                {verdict && POINT_GLYPH[verdict]}
                {p.label}
              </text>
            )}
          </g>
        );
      })}
    </>
  );
}

export function SketchQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const axes = asRecord(payload.axes);
  const yLabel = String(axes.y_label ?? "");
  const xLabels = asArray(axes.x_labels).map((l) => String(l ?? ""));
  const shape = typeof draft?.shape === "string" ? draft.shape : "";
  const strokes = asArray(draft?.strokes)
    .map((pt) => asArray(pt).map((n) => Number(n)))
    .filter((pt) => pt.length === 2 && pt.every(Number.isFinite));
  const final = isFinal(result);
  const keyPoints = final ? keyPointsOf(result?.key?.points) : [];
  const keyShape = final && typeof result?.key?.shape === "string" ? result.key.shape : "";
  const [drawing, setDrawing] = React.useState(false);
  const { frameRef, w: boardW, h: boardH } = useBoardSize();

  /** A fraction of the board, y up, as a point on it. */
  const onBoard = ([x, y]: number[]): [number, number] => [x * boardW, (1 - y) * boardH];

  /** Pointer position as a 0..1 fraction of the board, y up. */
  const at = (e: React.PointerEvent<SVGSVGElement>): [number, number] | null => {
    const box = e.currentTarget.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return null;
    const x = (e.clientX - box.left) / box.width;
    const y = 1 - (e.clientY - box.top) / box.height;
    // Rounded: this goes to the server as the answer, and
    // 0.19999999999999996 is noise in a payload — four places is finer
    // than anyone can draw, and §4.18 grades against a tolerance anyway.
    const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4;
    return [clamp(x), clamp(y)];
  };

  const extend = (e: React.PointerEvent<SVGSVGElement>, first = false) => {
    if (locked) return;
    const point = at(e);
    if (!point) return;
    onDraft({ ...asRecord(draft), strokes: first ? [point] : [...strokes, point] });
  };

  const shapeVerdict = (value: string): Verdict | null => {
    if (!final || keyShape === "") return null;
    if (keyShape === value) return "right";
    return shape === value ? "wrong" : null;
  };
  const keyShapeLabel = SKETCH_SHAPES.find((option) => option.value === keyShape)?.label;

  return (
    <TypeRoot testid="quiz-v2-sketch" locked={locked} final={final}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Instruction>Draw the line on the graph, or say what shape it has below.</Instruction>
        <Button
          size="sm"
          onClick={() => onDraft({ ...asRecord(draft), strokes: [] })}
          disabled={locked || strokes.length < 2}
          className="min-h-8"
          data-testid="quiz-v2-sketch-clear"
        >
          Clear
        </Button>
      </div>
      <EdgeBox className="flex flex-col gap-1.5">
        {yLabel && <Note>{yLabel}</Note>}
        <div ref={frameRef}>
          {/* Pointer events rather than mouse: one path covers a mouse, a
              finger and a stylus, and `setPointerCapture` keeps the line
              going if the student wanders outside the board mid-stroke. */}
          <svg
            viewBox={`0 0 ${boardW} ${boardH}`}
            // `overflow-visible`: a point of the model answer can sit on
            // the board's very edge (y = 1), and the SVG would cut its dot
            // and its name in half. The box's padding takes the spill.
            className={cn("block w-full touch-none overflow-visible", !locked && "cursor-crosshair")}
            // Runtime: the height that goes with the measured width.
            style={{ height: boardH }}
            role="application"
            aria-label="Draw the shape of the relationship"
            onPointerDown={(e) => {
              if (locked) return;
              (e.target as Element).setPointerCapture?.(e.pointerId);
              setDrawing(true);
              extend(e, true);
            }}
            onPointerMove={(e) => drawing && extend(e)}
            onPointerUp={() => setDrawing(false)}
            onPointerCancel={() => setDrawing(false)}
            data-testid="quiz-v2-sketch-board"
          >
            {GRID.map((share) => (
              <line
                key={share}
                x1={AXIS}
                x2={boardW - AXIS}
                y1={boardH * share}
                y2={boardH * share}
                strokeDasharray="2 6"
                className="stroke-border"
              />
            ))}
            <path
              d={`M${AXIS} ${AXIS} L${AXIS} ${boardH - AXIS} L${boardW - AXIS} ${boardH - AXIS}`}
              className="stroke-text-dim"
              fill="none"
              strokeWidth={2}
            />
            <ModelCurve points={keyPoints} at={onBoard} parts={result?.parts} />
            {strokes.length > 1 && (
              <polyline
                points={strokes.map((point) => onBoard(point).join(",")).join(" ")}
                className="stroke-accent"
                fill="none"
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
                data-testid="quiz-v2-sketch-line"
              />
            )}
          </svg>
        </div>
        <div className="flex justify-between gap-2 text-sm text-text-muted">
          {xLabels.map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </div>
      </EdgeBox>
      {/* A135: drawing needs a pointer, so the shape is also a choice — and
          the shape is what §4.18 actually grades, which makes choosing it a
          full answer rather than a lesser one. */}
      <fieldset className="m-0 min-w-0 border-0 p-0" disabled={locked}>
        <legend className="label-micro mb-2 p-0">Or say what shape it has</legend>
        <div className="flex flex-wrap gap-2">
          {SKETCH_SHAPES.map((option) => {
            const chosen = shape === option.value;
            const verdict = shapeVerdict(option.value);
            return (
              <Button
                key={option.value}
                onClick={() => !locked && onDraft({ ...asRecord(draft), shape: option.value })}
                disabled={locked}
                aria-pressed={chosen}
                data-state={verdict ?? undefined}
                className={cn(
                  "min-h-10",
                  // The chosen shape is the student's answer and keeps its
                  // ink when locked; the others take the button's own
                  // disabled look.
                  (verdict || chosen) && answerTone(verdict ?? "sel"),
                )}
                data-testid={`quiz-v2-sketch-shape-${option.value}`}
              >
                {option.label}
                {verdict && <VerdictMark verdict={verdict} small />}
              </Button>
            );
          })}
        </div>
      </fieldset>
      {final && result?.outcome !== "correct" && keyShapeLabel && (
        <Reveal testid="quiz-v2-sketch-answer">
          {keyShapeLabel}. The dashed line on the graph is the model answer.
        </Reveal>
      )}
    </TypeRoot>
  );
}

export function sketchAnswered(draft: Draft): boolean {
  const strokes = asArray(draft?.strokes);
  return strokes.length > 0 || (typeof draft?.shape === "string" && draft.shape !== "");
}
