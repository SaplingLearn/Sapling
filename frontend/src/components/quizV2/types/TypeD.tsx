"use client";

/**
 * Visual types (Phase 3 step 8; spec §4.16–§4.21):
 * label, sequence (and its rank variant), sketch, sort, highlight, position.
 *
 * **They drag, and none of them is drag-ONLY.** The handoff asks for
 * dragging ("Drag labels onto the diagram", "Drop each item into the right
 * group") and A135 asks for a keyboard path; those are not in tension, so
 * both are here and both call the same mover:
 *
 * - `label` and `sort` drag, or pick a chip then pick a target — two
 *   clicks, two taps or two key presses;
 * - `sequence` drags, or moves rows with named buttons;
 * - `position` is a slider, which is dragged AND is a native keyboard
 *   control, so it needed nothing extra;
 * - `sketch` draws with a pointer, or states the shape as a choice.
 *
 * Dragging is what most students will do. The other path is what keeps the
 * question answerable for the ones who cannot — on a phone, with a screen
 * reader, or with hands that are not steady.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { DragHandle, Ordinal, quizStyles as q } from "../kit";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, isIndex } from "./contract";
import { AI_DRAWN_LABEL, GeneratedDiagram, parseDiagram } from "./GeneratedDiagram";
import { useDragDrop } from "./useDragDrop";
import TEMPLATES from "@/lib/quizV2/diagramTemplates.json";

// ── label (§4.16) ──────────────────────────────────────────────────────────

interface TemplateDef {
  id: string;
  name: string;
  parts: string[];
  slots: { id: string; x: number; y: number }[];
  viewbox: number[];
}

const TEMPLATE_BY_ID: Record<string, TemplateDef> = Object.fromEntries(
  (TEMPLATES as TemplateDef[]).map((t) => [t.id, t]),
);

export function templateById(id: string): TemplateDef | undefined {
  return TEMPLATE_BY_ID[id];
}

/**
 * A curated template's frame and slots.
 *
 * The artwork for the twenty templates is a design-handoff asset
 * (`frontend/src/components/quizV2/diagrams/`, §4.16 step 1) and is not in
 * the repo yet. Until it is, the slots are drawn from the shared JSON — the
 * same coordinates the backend keys the answer on — so the question is
 * fully answerable, and the drawing drops in behind them without this
 * component changing.
 */
function TemplateFrame({
  template,
  children,
}: {
  template: TemplateDef;
  children?: React.ReactNode;
}) {
  const [w, h] = template.viewbox;
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className="h-auto w-full"
      role="img"
      aria-label={template.name}
      data-testid={`quiz-v2-template-${template.id}`}
    >
      {/* rx 16: §4.3's canvas radius. */}
      <rect x={1} y={1} width={w - 2} height={h - 2} rx={16} className="fill-bg-subtle stroke-border" />
      {children}
    </svg>
  );
}

export function LabelQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const diagram = asRecord(payload.diagram);
  const chips = asArray(payload.chips).map((c) => String(c ?? ""));
  const slots = asArray(payload.slots).map((s) => {
    const row = asRecord(s);
    return { id: String(row.id ?? ""), x: Number(row.x) || 0, y: Number(row.y) || 0 };
  });
  const placed = asRecord(draft?.slots);
  const parts = result?.parts ?? null;
  const [held, setHeld] = React.useState<number | null>(null);

  const place = (slotId: string) => {
    if (locked || held === null) return;
    onDraft({ slots: { ...placed, [slotId]: held } });
    setHeld(null);
  };

  const drag = useDragDrop((source, target) => {
    if (locked) return;
    onDraft({ slots: { ...placed, [String(target)]: source } });
    setHeld(null);
  }, !locked);

  const clear = (slotId: string) => {
    if (locked) return;
    const next = { ...placed };
    delete next[slotId];
    onDraft({ slots: next });
  };

  const generated = diagram.kind === "generated" ? parseDiagram(diagram.spec) : null;
  const template = diagram.kind === "template" ? templateById(String(diagram.id ?? "")) : undefined;

  const targets = slots.map((slot) => {
    const chipIndex = placed[slot.id];
    const marked = parts?.[slot.id];
    return (
      <g key={slot.id} transform={`translate(${slot.x} ${slot.y})`}>
        <foreignObject x={-48} y={-14} width={96} height={28}>
          <button
            type="button"
            {...drag.target(slot.id)}
            onClick={() => (isIndex(chipIndex) ? clear(slot.id) : place(slot.id))}
            disabled={locked}
            aria-label={
              isIndex(chipIndex)
                ? `${slot.id}: ${chips[chipIndex as number] ?? ""}. Select to remove.`
                : `${slot.id}: empty. Select to place the held label.`
            }
            className={cn(
              "h-7 w-full truncate rounded-quiz border px-1 text-2xs",
              marked === true
                ? "border-accent bg-accent/15 text-text"
                : marked === false
                  ? "border-err text-text"
                  : isIndex(chipIndex)
                    ? "border-accent bg-bg-panel text-text"
                    // Dashed and flat, not raised: an empty slot is a place
                    // to drop something, not a key to press (§4.3's drop
                    // targets; matches SortQuestion's bucket below).
                    : "border-dashed border-border-strong bg-bg-panel text-text-muted",
            )}
            data-testid={`quiz-v2-slot-${slot.id}`}
          >
            {isIndex(chipIndex) ? chips[chipIndex as number] : "—"}
          </button>
        </foreignObject>
      </g>
    );
  });

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-label">
      {generated ? (
        <>
          <GeneratedDiagram spec={generated}>{targets}</GeneratedDiagram>
          {/* §4.16: a student should always know which diagrams came from
              their course and which came from us. */}
          <p className="text-xs text-text-muted" data-testid="quiz-v2-ai-drawn">
            {AI_DRAWN_LABEL}
          </p>
        </>
      ) : template ? (
        <TemplateFrame template={template}>{targets}</TemplateFrame>
      ) : (
        <p className="text-md text-text-dim" data-testid="quiz-v2-diagram-missing">
          This diagram could not be drawn. You can report the question from the feedback card.
        </p>
      )}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Labels">
        {chips.map((chip, index) => {
          const used = Object.values(placed).includes(index);
          return (
            <button
              key={index}
              type="button"
              {...drag.source(index)}
              onClick={() => !locked && setHeld(held === index ? null : index)}
              disabled={locked || used}
              aria-pressed={held === index}
              className={cn(
                "rounded-quiz border-[1.5px] px-3 py-1.5 text-base font-medium",
                q.raisedSm,
                held === index
                  ? cn("border-accent bg-accent-soft text-accent [--raise:var(--sap-300)]", q.lifted)
                  : used
                    // A spent label stays on the board, struck through
                    // rather than removed: a student has to be able to
                    // see what they have already placed.
                    ? "border-border text-text-dim line-through [--raise:var(--raise-neutral)] opacity-60"
                    : "border-border bg-bg-panel text-text [--raise:var(--raise-neutral)]",
              )}
              data-testid={`quiz-v2-chip-${index}`}
            >
              {chip}
            </button>
          );
        })}
      </div>
      {/* The handoff says "Drag labels onto the diagram", and dragging
          works. Clicking is the path A135 needs, so this line names it too:
          a student who cannot drag must be told what else to do. */}
      <p className="text-xs text-text-muted" data-testid="quiz-v2-label-how">
        {held === null
          ? "Drag a label onto the diagram, or choose a label then choose where it goes."
          : `Holding “${chips[held]}”. Choose where it goes.`}
      </p>
    </div>
  );
}

export function labelAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const slots = asArray(payload.slots);
  if (slots.length === 0) return false;
  const placed = asRecord(draft?.slots);
  return slots.every((s) => isIndex(placed[String(asRecord(s).id ?? "")]));
}

// ── sequence and rank (§4.17) ──────────────────────────────────────────────

export function SequenceQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const items = asArray(payload.items).map((i) => String(i ?? ""));
  const order = asArray(draft?.order).filter(isIndex) as number[];
  const current = order.length === items.length ? order : items.map((_item, i) => i);
  const parts = result?.parts ?? null;

  const move = (from: number, to: number) => {
    if (locked || to < 0 || to >= current.length) return;
    const next = [...current];
    const [moved] = next.splice(from, 1);
    next.splice(to, 0, moved);
    onDraft({ order: next });
  };
  // Declared AFTER `move`: the React Compiler refuses a closure that reads
  // a `const` from above its declaration, and it is right to — the hook
  // would capture a binding that is not initialised yet.
  const drag = useDragDrop((source, target) => move(source, Number(target)), !locked);

  return (
    <ol className="flex flex-col gap-1.5" data-testid="quiz-v2-sequence">
      {current.map((itemIndex, position) => {
        const marked = parts?.[String(position)];
        return (
          <li
            key={itemIndex}
            {...drag.source(position)}
            {...drag.target(position)}
            className={cn(
              // Measured 958x56, radius 14 (§ Sequence row); the design's
              // bouncier transform easing belongs on quizV2.module.css's
              // .raisedSm and is out of this file's scope.
              "flex min-h-14 items-center gap-3 rounded-quiz border-[1.5px] bg-bg-panel px-3.5 py-2.5",
              q.raisedSm,
              // The row being dragged over lifts, so the gap a student is
              // about to drop into is visible before they let go.
              drag.over === position && cn("border-accent [--raise:var(--sap-300)]", q.lifted),
              marked === true
                ? "border-state-mastery [--raise:var(--raise-ok)]"
                : marked === false
                  ? "border-state-struggle [--raise:var(--raise-err)]"
                  : "border-border [--raise:var(--raise-neutral)]",
            )}
            data-testid={`quiz-v2-sequence-${position}`}
          >
            <DragHandle />
            <Ordinal n={position + 1} />
            <span className="flex-1 text-base text-text">{items[itemIndex]}</span>
            <span className="flex gap-1">
              <button
                type="button"
                onClick={() => move(position, position - 1)}
                disabled={locked || position === 0}
                aria-label={`Move “${items[itemIndex]}” up`}
                className={cn(
                  // 34x34 radius 9 (measured): no exact radius token, so
                  // rounded-md (10) is the nearest. Raised like any button.
                  "grid size-[34px] place-items-center rounded-md border-[1.5px] border-border bg-bg-panel text-md text-text hover:bg-bg-subtle disabled:opacity-40 [--raise:var(--raise-neutral)]",
                  q.raisedSm,
                )}
                data-testid={`quiz-v2-sequence-up-${position}`}
              >
                ↑
              </button>
              <button
                type="button"
                onClick={() => move(position, position + 1)}
                disabled={locked || position === current.length - 1}
                aria-label={`Move “${items[itemIndex]}” down`}
                className={cn(
                  "grid size-[34px] place-items-center rounded-md border-[1.5px] border-border bg-bg-panel text-md text-text hover:bg-bg-subtle disabled:opacity-40 [--raise:var(--raise-neutral)]",
                  q.raisedSm,
                )}
                data-testid={`quiz-v2-sequence-down-${position}`}
              >
                ↓
              </button>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function sequenceAnswered(_draft: Draft, payload: Record<string, unknown>): boolean {
  // §4.17: the order it is shown in IS an answer — a student who thinks it
  // is already right should be able to say so. Check is lit from the start,
  // which surprises people, so the how-to preview says it outright.
  return asArray(payload.items).length > 0;
}

// ── sketch (§4.18) ─────────────────────────────────────────────────────────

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

export function SketchQuestion({ payload, draft, onDraft, locked }: TypeProps) {
  const axes = asRecord(payload.axes);
  const yLabel = String(axes.y_label ?? "");
  const xLabels = asArray(axes.x_labels).map((l) => String(l ?? ""));
  const shape = typeof draft?.shape === "string" ? draft.shape : "";
  const strokes = asArray(draft?.strokes)
    .map((pt) => asArray(pt).map((n) => Number(n)))
    .filter((pt) => pt.length === 2 && pt.every(Number.isFinite));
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

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-sketch">
      <div className="flex gap-2">
        <span className="self-center text-xs text-text-muted">{yLabel}</span>
        <div className="flex-1">
          {/* "Draw on the graph" (handoff). Pointer events rather than
              mouse: one path covers a mouse, a finger and a stylus, and
              `setPointerCapture` keeps the line going if the student
              wanders outside the box mid-stroke. */}
          <svg
            ref={boardRef}
            viewBox="0 0 100 60"
            // Radius 16: §4.3's canvas radius.
            className="h-40 w-full touch-none rounded-lg border border-border bg-bg-subtle"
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
            <path d="M4 56 L98 56 M4 56 L4 2" className="stroke-border" fill="none" strokeWidth="0.8" />
            {strokes.length > 1 && (
              <polyline
                points={strokes.map(([x, y]) => `${4 + x * 94},${56 - y * 54}`).join(" ")}
                className="stroke-accent"
                fill="none"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                data-testid="quiz-v2-sketch-line"
              />
            )}
          </svg>
          <div className="flex justify-between text-2xs text-text-muted">
            {xLabels.map((label, i) => (
              <span key={i}>{label}</span>
            ))}
          </div>
        </div>
      </div>
      {/* A135: drawing needs a pointer, so the shape is also a choice — and
          the shape is what §4.18 actually grades, which makes choosing it a
          full answer rather than a lesser one. */}
      <fieldset className="flex flex-col gap-2">
        <legend className="text-md text-text">Or say what shape it has</legend>
        <div className="flex flex-wrap gap-1.5">
          {SKETCH_SHAPES.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => !locked && onDraft({ ...asRecord(draft), shape: option.value })}
              disabled={locked}
              aria-pressed={shape === option.value}
              className={cn(
                // A shape chip (§4.3's raised chips), same language as the
                // label/sort chips above rather than a hand-rolled shadow.
                "rounded-quiz border-[1.5px] px-2 py-1 text-md",
                q.raisedSm,
                shape === option.value
                  ? cn("border-accent bg-accent-soft text-accent [--raise:var(--sap-300)]", q.lifted)
                  : "border-border bg-bg-panel text-text [--raise:var(--raise-neutral)]",
              )}
              data-testid={`quiz-v2-sketch-shape-${option.value}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>
      {strokes.length > 1 && !locked && (
        <button
          type="button"
          onClick={() => onDraft({ ...asRecord(draft), strokes: [] })}
          className="self-start text-xs text-text-muted underline"
          data-testid="quiz-v2-sketch-clear"
        >
          Clear the line
        </button>
      )}
    </div>
  );
}

export function sketchAnswered(draft: Draft): boolean {
  const strokes = asArray(draft?.strokes);
  return strokes.length > 0 || typeof draft?.shape === "string" && draft.shape !== "";
}

// ── sort (§4.19) ───────────────────────────────────────────────────────────

export function SortQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const buckets = asArray(payload.buckets).map((b) => String(b ?? ""));
  const items = asArray(payload.items).map((i) => String(i ?? ""));
  const placed = asRecord(draft?.bucket_of);
  const parts = result?.parts ?? null;
  const [held, setHeld] = React.useState<number | null>(null);

  const drop = (bucket: number) => {
    if (locked || held === null) return;
    onDraft({ bucket_of: { ...placed, [String(held)]: bucket } });
    setHeld(null);
  };
  const drag = useDragDrop((source, target) => {
    if (locked) return;
    onDraft({ bucket_of: { ...placed, [String(source)]: Number(target) } });
    setHeld(null);
  }, !locked);

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-sort">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Items to sort">
        {items.map((item, index) =>
          isIndex(placed[String(index)]) ? null : (
            <button
              key={index}
              type="button"
              {...drag.source(index)}
              onClick={() => !locked && setHeld(held === index ? null : index)}
              disabled={locked}
              aria-pressed={held === index}
              className={cn(
                "rounded-quiz border-[1.5px] px-3 py-1.5 text-base font-medium",
                q.raisedSm,
                held === index
                  ? cn("border-accent bg-accent-soft text-accent [--raise:var(--sap-300)]", q.lifted)
                  : "border-border bg-bg-panel text-text [--raise:var(--raise-neutral)]",
              )}
              data-testid={`quiz-v2-sort-item-${index}`}
            >
              {item}
            </button>
          ),
        )}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        {buckets.map((bucket, b) => (
          <div key={b} className="flex flex-col gap-1.5">
            <button
              type="button"
              {...drag.target(b)}
              onClick={() => drop(b)}
              disabled={locked || (held === null && drag.dragging === null)}
              className={cn(
                // Dashed, and recessed rather than raised: a bucket is a
                // place to put something, not a key to press, and the
                // dashes are what say "this is an opening".
                "min-h-14 rounded-quiz border-[1.5px] border-dashed bg-bg-subtle p-3 text-left text-base font-semibold text-text transition-colors disabled:opacity-60",
                drag.over === b ? "border-accent bg-accent-soft" : "border-border-strong",
              )}
              data-testid={`quiz-v2-bucket-${b}`}
            >
              {bucket}
              {held !== null && <span className="ml-1 text-xs text-text-muted">— put it here</span>}
            </button>
            <ul className="flex flex-wrap gap-1.5">
              {items.map((item, index) =>
                placed[String(index)] === b ? (
                  <li key={index}>
                    <button
                      type="button"
                      onClick={() => {
                        if (locked) return;
                        const next = { ...placed };
                        delete next[String(index)];
                        onDraft({ bucket_of: next });
                      }}
                      disabled={locked}
                      aria-label={`${item}, in ${bucket}. Select to take it out.`}
                      className={cn(
                        "rounded-xs border px-2 py-0.5 text-md",
                        parts?.[String(index)] === true
                          ? "border-accent text-text"
                          : parts?.[String(index)] === false
                            ? "border-err text-text"
                            : "border-border text-text",
                      )}
                      data-testid={`quiz-v2-sorted-${index}`}
                    >
                      {item}
                    </button>
                  </li>
                ) : null,
              )}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
}

export function sortAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const items = asArray(payload.items);
  if (items.length === 0) return false;
  const placed = asRecord(draft?.bucket_of);
  return items.every((_item, index) => isIndex(placed[String(index)]));
}

// ── highlight (§4.20) ──────────────────────────────────────────────────────

export function HighlightQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const sentences = asArray(payload.sentences).map((s) => String(s ?? ""));
  const tokens = asArray(payload.tokens).map((t) => String(t ?? ""));
  const spans = sentences.length > 0 ? sentences : tokens;
  const chosen = (asArray(draft?.spans).filter(isIndex) as number[]) ?? [];
  const parts = result?.parts ?? null;

  const toggle = (index: number) => {
    if (locked) return;
    onDraft({
      spans: chosen.includes(index)
        ? chosen.filter((i) => i !== index)
        : [...chosen, index].sort((a, b) => a - b),
    });
  };

  return (
    <div className="flex flex-col gap-2" data-testid="quiz-v2-highlight">
      <div className="flex flex-wrap gap-1 text-md leading-7 text-text">
        {spans.map((span, index) => (
          <button
            key={index}
            type="button"
            onClick={() => toggle(index)}
            disabled={locked}
            aria-pressed={chosen.includes(index)}
            className={cn(
              "rounded-xs px-1 text-left",
              parts?.[String(index)] === true
                ? "bg-accent/30"
                : parts?.[String(index)] === false
                  ? "bg-err/20"
                  : chosen.includes(index)
                    ? "bg-accent/20"
                    : "hover:bg-bg-subtle",
            )}
            data-testid={`quiz-v2-span-${index}`}
          >
            {span}
          </button>
        ))}
      </div>
      <p className="text-xs text-text-muted">Select again to unselect.</p>
    </div>
  );
}

export function highlightAnswered(draft: Draft): boolean {
  return (asArray(draft?.spans).filter(isIndex) as number[]).length > 0;
}

// ── position (§4.21) ───────────────────────────────────────────────────────

export function PositionQuestion({ payload, draft, onDraft, locked }: TypeProps) {
  const scale = asRecord(payload.scale);
  const markers = asArray(payload.markers).map((m) => String(m ?? ""));
  const positions = asArray(draft?.positions).map((n) => Number(n));

  const set = (index: number, value: number) => {
    if (locked) return;
    const next = markers.map((_m, i) => (i === index ? value : (positions[i] ?? -1)));
    onDraft({ positions: next });
  };

  return (
    <div className="flex flex-col gap-4" data-testid="quiz-v2-position">
      <div className="flex justify-between text-xs text-text-muted">
        <span>{String(scale.min_label ?? "Low")}</span>
        <span>{String(scale.max_label ?? "High")}</span>
      </div>
      {markers.map((marker, index) => {
        const value = positions[index];
        const placed = Number.isFinite(value) && value >= 0;
        return (
          <div key={index} className="flex items-center gap-2">
            <span className="w-28 shrink-0 text-md text-text">{marker}</span>
            {/* A slider is a native keyboard control (A135): arrows move it,
                Home and End jump to the ends. Nothing to re-implement. */}
            <input
              type="range"
              min={0}
              max={100}
              value={placed ? Math.round(value * 100) : 50}
              onChange={(e) => set(index, Number(e.target.value) / 100)}
              disabled={locked}
              aria-label={`${marker} on the scale`}
              className="flex-1 accent-accent"
              data-testid={`quiz-v2-position-${index}`}
            />
            <span className="w-8 text-right text-xs text-text-muted">
              {placed ? Math.round(value * 100) : "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

export function positionAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const markers = asArray(payload.markers);
  if (markers.length === 0) return false;
  const positions = asArray(draft?.positions).map((n) => Number(n));
  // Every marker MOVED, not merely present: a slider sitting at its default
  // is a marker the student has not placed, and counting it would submit
  // "all exactly in the middle" as a considered answer.
  return markers.every((_m, i) => Number.isFinite(positions[i]) && positions[i] >= 0);
}
