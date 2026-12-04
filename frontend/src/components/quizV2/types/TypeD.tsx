"use client";

/**
 * Visual types (Phase 3 step 8; spec §4.16–§4.21):
 * label, sequence (and its rank variant), sketch, sort, highlight, position.
 *
 * **Every one of these has a keyboard path** (§13 A135). Four of them are
 * described in the spec as dragging, and dragging is the interaction that
 * fails on a phone, fails with a screen reader, and fails for anyone whose
 * hands are not steady. So none of them is drag-ONLY:
 *
 * - `label` and `sort` place by picking a chip then picking a target, which
 *   is two clicks, two taps or two key presses;
 * - `sequence` moves rows with the arrow keys as well as by dragging;
 * - `position` is a slider, which is a native keyboard control;
 * - `sketch` offers the shape as a choice when pointer drawing is not on.
 *
 * Dragging can be added on top of any of them later; what cannot be added
 * later is a student who gave up on question 7.
 */

import React from "react";

import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, isIndex } from "./contract";
import { AI_DRAWN_LABEL, GeneratedDiagram, parseDiagram } from "./GeneratedDiagram";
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
      <rect x={1} y={1} width={w - 2} height={h - 2} rx={10} className="fill-bg-subtle stroke-border" />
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
            onClick={() => (isIndex(chipIndex) ? clear(slot.id) : place(slot.id))}
            disabled={locked}
            aria-label={
              isIndex(chipIndex)
                ? `${slot.id}: ${chips[chipIndex as number] ?? ""}. Select to remove.`
                : `${slot.id}: empty. Select to place the held label.`
            }
            className={cn(
              "h-7 w-full truncate rounded-xs border px-1 text-2xs",
              marked === true
                ? "border-accent bg-accent/15 text-text"
                : marked === false
                  ? "border-err text-text"
                  : isIndex(chipIndex)
                    ? "border-accent bg-bg-panel text-text"
                    : "border-dashed border-border bg-bg-panel text-text-muted",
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
              onClick={() => !locked && setHeld(held === index ? null : index)}
              disabled={locked || used}
              aria-pressed={held === index}
              className={cn(
                "rounded-xs border px-2 py-1 text-md",
                held === index
                  ? "border-accent bg-accent/15 text-text"
                  : used
                    ? "border-border text-text-dim line-through"
                    : "border-border bg-bg-panel text-text hover:bg-bg-subtle",
              )}
              data-testid={`quiz-v2-chip-${index}`}
            >
              {chip}
            </button>
          );
        })}
      </div>
      {/* Two clicks, not a drag (A135): pick a label, then pick where it
          goes. The same two taps on a phone and the same two key presses
          with a keyboard. */}
      <p className="text-xs text-text-muted" data-testid="quiz-v2-label-how">
        {held === null
          ? "Choose a label, then choose where it goes."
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

  return (
    <ol className="flex flex-col gap-1.5" data-testid="quiz-v2-sequence">
      {current.map((itemIndex, position) => {
        const marked = parts?.[String(position)];
        return (
          <li
            key={itemIndex}
            className={cn(
              "flex items-center gap-2 rounded-sm border bg-bg-panel p-2",
              marked === true ? "border-accent" : marked === false ? "border-err" : "border-border",
            )}
            data-testid={`quiz-v2-sequence-${position}`}
          >
            <span className="w-4 text-xs text-text-muted">{position + 1}</span>
            <span className="flex-1 text-md text-text">{items[itemIndex]}</span>
            <span className="flex gap-1">
              <button
                type="button"
                onClick={() => move(position, position - 1)}
                disabled={locked || position === 0}
                aria-label={`Move “${items[itemIndex]}” up`}
                className="rounded-xs border border-border px-1.5 text-md text-text disabled:opacity-40"
                data-testid={`quiz-v2-sequence-up-${position}`}
              >
                ↑
              </button>
              <button
                type="button"
                onClick={() => move(position, position + 1)}
                disabled={locked || position === current.length - 1}
                aria-label={`Move “${items[itemIndex]}” down`}
                className="rounded-xs border border-border px-1.5 text-md text-text disabled:opacity-40"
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

/** The shapes a student can claim without drawing (§4.18's `shape` key). */
export const SKETCH_SHAPES = [
  { value: "rising", label: "Rises" },
  { value: "falling", label: "Falls" },
  { value: "step", label: "Steps up, then flat" },
  { value: "curve", label: "Rises then levels off" },
];

export function SketchQuestion({ payload, draft, onDraft, locked }: TypeProps) {
  const axes = asRecord(payload.axes);
  const yLabel = String(axes.y_label ?? "");
  const xLabels = asArray(axes.x_labels).map((l) => String(l ?? ""));
  const shape = typeof draft?.shape === "string" ? draft.shape : "";

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-sketch">
      <div className="flex gap-2">
        <span className="text-xs text-text-muted">{yLabel}</span>
        <div className="flex-1 rounded-sm border border-border bg-bg-subtle p-3">
          <div className="flex justify-between text-2xs text-text-muted">
            {xLabels.map((label, i) => (
              <span key={i}>{label}</span>
            ))}
          </div>
        </div>
      </div>
      {/* A135: pointer drawing is an enhancement, not the only way in. The
          shape is what §4.18 actually grades, so choosing it IS an answer
          rather than a lesser one. */}
      <fieldset className="flex flex-col gap-2">
        <legend className="text-md text-text">What shape does it have?</legend>
        <div className="flex flex-wrap gap-1.5">
          {SKETCH_SHAPES.map((option) => (
            <button
              key={option.value}
              type="button"
              onClick={() => !locked && onDraft({ ...asRecord(draft), shape: option.value })}
              disabled={locked}
              aria-pressed={shape === option.value}
              className={cn(
                "rounded-xs border px-2 py-1 text-md",
                shape === option.value
                  ? "border-accent bg-accent/15 text-text"
                  : "border-border bg-bg-panel text-text hover:bg-bg-subtle",
              )}
              data-testid={`quiz-v2-sketch-${option.value}`}
            >
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>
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

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-sort">
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Items to sort">
        {items.map((item, index) =>
          isIndex(placed[String(index)]) ? null : (
            <button
              key={index}
              type="button"
              onClick={() => !locked && setHeld(held === index ? null : index)}
              disabled={locked}
              aria-pressed={held === index}
              className={cn(
                "rounded-xs border px-2 py-1 text-md",
                held === index
                  ? "border-accent bg-accent/15 text-text"
                  : "border-border bg-bg-panel text-text hover:bg-bg-subtle",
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
              onClick={() => drop(b)}
              disabled={locked || held === null}
              className="rounded-sm border border-dashed border-border p-2 text-left text-md text-text disabled:opacity-60"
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
