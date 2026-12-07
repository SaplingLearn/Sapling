"use client";

/**
 * Sketch (spec §4.18; `Quiz Simulation.dc.html`'s `isSketch` block).
 *
 * A tool row over a 1000x300 board. The line is a pointer drawing (a mouse, a
 * finger or a stylus through one path), or the shape is said as a choice, which
 * is the keyboard path and is graded as the same claim.
 *
 * - **checking and try again** (`locked`, no `result`): the board and the chips
 *   stop responding; the line stays as drawn and nothing about the key shows;
 * - **final** (`result`): the model curve is laid over the student's line as a
 *   dashed stroke with its key points named, and the shape the key names is
 *   marked on the chips.
 *
 * The prototype's Eraser and Undo are not here: they need a draft of several
 * strokes, and what this type sends is one polyline (`strokes`) and a `shape`.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { VerdictBadge, quizStyles as q } from "../kit";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord } from "./contract";
import { TONE, isFinal } from "./TypeDTone";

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

/** The board's own units: 1000x300, the frame's canvas. */
const BOARD_W = 1000;
const BOARD_H = 300;
/** Where the axes are drawn. Decoration only: a drawn point is stored as a
 *  fraction of the whole board, as it always was. */
const AXIS_X = 40;
const AXIS_Y = 270;
const GRID_Y = [75, 150, 225];

/** A fraction of the board, y up, as a point on it. */
function onBoard([x, y]: number[]): string {
  return `${x * BOARD_W},${(1 - y) * BOARD_H}`;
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
  const boardRef = React.useRef<SVGSVGElement>(null);

  /** Pointer position as a 0..1 fraction of the board, y up. */
  const at = (e: React.PointerEvent): [number, number] | null => {
    const box = boardRef.current?.getBoundingClientRect();
    if (!box || box.width === 0 || box.height === 0) return null;
    const x = (e.clientX - box.left) / box.width;
    const y = 1 - (e.clientY - box.top) / box.height;
    // Rounded: this goes to the server as the answer, and
    // 0.19999999999999996 is noise in a payload — four places is finer
    // than anyone can draw, and §4.18 grades against a tolerance anyway.
    const clamp = (n: number) => Math.round(Math.min(1, Math.max(0, n)) * 1e4) / 1e4;
    return [clamp(x), clamp(y)];
  };

  const extend = (e: React.PointerEvent, first = false) => {
    if (locked) return;
    const point = at(e);
    if (!point) return;
    onDraft({ ...asRecord(draft), strokes: first ? [point] : [...strokes, point] });
  };

  const canClear = !locked && strokes.length > 1;

  return (
    <div
      className="flex flex-col gap-3"
      data-testid="quiz-v2-sketch"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      <div className="flex flex-wrap items-center gap-2.5" role="toolbar" aria-label="Drawing tools">
        {/* The pen is the only tool, so it is drawn as the one that is on. */}
        <span
          className={cn(
            "inline-flex h-10 items-center rounded-quiz-key border-[1.5px] px-4 text-[15px] font-semibold text-accent-ink",
            q.raisedSm,
            TONE.sel,
          )}
          data-testid="quiz-v2-sketch-pen"
        >
          Pen
        </span>
        <button
          type="button"
          onClick={() => onDraft({ ...asRecord(draft), strokes: [] })}
          disabled={!canClear}
          className={cn(
            "inline-flex h-10 items-center rounded-quiz-key border-[1.5px] px-4 text-[15px] font-semibold text-text disabled:text-ink-400",
            q.raisedSm,
            TONE.plain,
          )}
          data-testid="quiz-v2-sketch-clear"
        >
          Clear
        </button>
      </div>
      <div>
        {/* "Draw on the graph" (handoff). Pointer events rather than
            mouse: one path covers a mouse, a finger and a stylus, and
            `setPointerCapture` keeps the line going if the student
            wanders outside the box mid-stroke. */}
        <svg
          ref={boardRef}
          viewBox={`0 0 ${BOARD_W} ${BOARD_H}`}
          // Radius 16: the frame's canvas.
          className="h-auto w-full touch-none rounded-lg border border-border bg-bg-panel"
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
          {GRID_Y.map((y) => (
            <line
              key={y}
              x1={AXIS_X}
              x2={BOARD_W - 20}
              y1={y}
              y2={y}
              strokeDasharray="2 6"
              className="stroke-border"
            />
          ))}
          <path
            d={`M${AXIS_X} 20 L${AXIS_X} ${AXIS_Y} L${BOARD_W - 20} ${AXIS_Y}`}
            className="stroke-text-dim"
            fill="none"
            strokeWidth={2}
          />
          <text x={AXIS_X + 10} y={18} className="fill-text-muted text-[12px]">
            {yLabel}
          </text>
          {keyPoints.length > 1 && (
            <polyline
              points={keyPoints.map((p) => onBoard([p.x, p.y])).join(" ")}
              className="stroke-info"
              fill="none"
              strokeWidth={3}
              strokeDasharray="8 6"
              data-testid="quiz-v2-sketch-model"
            />
          )}
          {keyPoints.map((p, i) => (
            <g key={i} data-testid={`quiz-v2-sketch-key-${i}`}>
              <circle cx={p.x * BOARD_W} cy={(1 - p.y) * BOARD_H} r={9} className="fill-bg-panel stroke-info" strokeWidth={2} />
              {p.label && (
                <text x={p.x * BOARD_W + 16} y={(1 - p.y) * BOARD_H + 4} className="fill-info text-[13px] font-bold">
                  {p.label}
                </text>
              )}
            </g>
          ))}
          {strokes.length > 1 && (
            <polyline
              points={strokes.map(onBoard).join(" ")}
              className="stroke-accent"
              fill="none"
              strokeWidth={4}
              strokeLinecap="round"
              strokeLinejoin="round"
              data-testid="quiz-v2-sketch-line"
            />
          )}
        </svg>
        <div className="mt-1.5 flex justify-between px-2 text-xs font-semibold text-text-dim">
          {xLabels.map((label, i) => (
            <span key={i}>{label}</span>
          ))}
        </div>
      </div>
      {/* A135: drawing needs a pointer, so the shape is also a choice — and
          the shape is what §4.18 actually grades, which makes choosing it a
          full answer rather than a lesser one. */}
      <fieldset className="flex flex-col gap-2" disabled={locked}>
        <legend className="mb-2 text-md text-text">Or say what shape it has</legend>
        <div className="flex flex-wrap gap-2.5">
          {SKETCH_SHAPES.map((option) => {
            const chosen = shape === option.value;
            const isKey = final && keyShape === option.value;
            const wrongPick = final && chosen && keyShape !== "" && !isKey;
            return (
              <button
                key={option.value}
                type="button"
                onClick={() => !locked && onDraft({ ...asRecord(draft), shape: option.value })}
                disabled={locked}
                aria-pressed={chosen}
                data-state={isKey ? "right" : wrongPick ? "wrong" : undefined}
                className={cn(
                  // A shape chip: the same key as the tool row above.
                  "inline-flex h-10 items-center gap-2 rounded-quiz-key border-[1.5px] px-4 text-[15px] font-semibold text-text",
                  q.raisedSm,
                  isKey ? TONE.right : wrongPick ? TONE.wrong : chosen ? cn(TONE.sel, q.lifted) : TONE.plain,
                )}
                data-testid={`quiz-v2-sketch-shape-${option.value}`}
              >
                {option.label}
                {(isKey || wrongPick) && <VerdictBadge verdict={isKey ? "correct" : "wrong"} size={20} />}
              </button>
            );
          })}
        </div>
      </fieldset>
    </div>
  );
}

export function sketchAnswered(draft: Draft): boolean {
  const strokes = asArray(draft?.strokes);
  return strokes.length > 0 || (typeof draft?.shape === "string" && draft.shape !== "");
}
