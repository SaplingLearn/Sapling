"use client";

/**
 * Visual types (Phase 3 step 8; spec §4.16–§4.21):
 * label, sequence (and its rank variant), sketch, sort, highlight, position.
 *
 * **They drag, and none of them is drag-ONLY.** The handoff asks for
 * dragging ("Drag labels onto the diagram", "Drop each item into the
 * right group") and A135 asks for a keyboard path; those are not in
 * tension, so both are here and both call the same mover:
 *
 * - `label` and `sort` drag, or pick a chip then pick a target — two
 *   clicks, two taps or two key presses;
 * - `sequence` drags, or moves rows with named buttons;
 * - `position` is dragged along a track, and every marker also has a native
 *   range input, so the keyboard needed nothing extra;
 * - `sketch` draws with a pointer, or states the shape as a choice.
 *
 * Dragging is what most students will do. The other path is what keeps the
 * question answerable for the ones who cannot — on a phone, with a screen
 * reader, or with hands that are not steady.
 *
 * Every type here has the same three states. While the answer is being
 * checked, or after a first wrong attempt, it is `locked` with no `result`:
 * the answer stays as the student left it and nothing says which part is
 * right. Only a `result` (the final feedback) marks the answer and draws the
 * right one in place.
 *
 * Label, sketch and position live in their own files and are re-exported here,
 * so the registry's import does not change.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { DragHandle, Ordinal, VerdictBadge, quizStyles as q } from "../kit";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, isIndex } from "./contract";
import { TONE, type Tone, isFinal, keyIndices } from "./TypeDTone";
import { useDragDrop } from "./useDragDrop";

export { LabelQuestion, labelAnswered, templateById } from "./TypeDLabel";
export { PositionQuestion, positionAnswered } from "./TypeDPosition";
export { SKETCH_SHAPES, SketchQuestion, sketchAnswered } from "./TypeDSketch";

// ── sequence and rank (§4.17) ──────────────────────────────────────────────

/** A move arrow's chevron: the frame draws two borderless 34px buttons. */
function Chevron({ up }: { up: boolean }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={up ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
    </svg>
  );
}

export function SequenceQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const items = asArray(payload.items).map((i) => String(i ?? ""));
  const order = asArray(draft?.order).filter(isIndex) as number[];
  const current = order.length === items.length ? order : items.map((_item, i) => i);
  const final = isFinal(result);
  const keyOrder = final ? keyIndices(result?.key?.order) : null;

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
    <ol
      className="flex flex-col gap-3"
      data-testid="quiz-v2-sequence"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      {current.map((itemIndex, position) => {
        // Right when the key puts this item here; the whole order is right
        // when the grader said so. Never decided before the key is revealed.
        const good = !final
          ? null
          : result?.outcome === "correct"
            ? true
            : keyOrder
              ? keyOrder[position] === itemIndex
              : null;
        const shouldBe = good === false && keyOrder ? items[keyOrder[position]] : null;
        const tone: Tone =
          good === true ? "right" : good === false ? "wrong" : drag.dragging === position ? "sel" : "plain";
        return (
          <li key={itemIndex} className="flex items-center gap-3">
            <Ordinal n={position + 1} />
            <div
              {...drag.source(position)}
              {...drag.target(position)}
              className={cn(
                // Measured 958x56, radius 14 (§ Sequence row); the design's
                // bouncier transform easing belongs on quizV2.module.css's
                // .raisedSm and is out of this file's scope.
                "flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-quiz border-[1.5px] py-2 pr-2.5 pl-4",
                q.raisedSm,
                TONE[tone],
                // The row being dragged over lifts, so the gap a student is
                // about to drop into is visible before they let go.
                drag.over === position && cn("border-accent", q.lifted),
                locked ? "cursor-default" : "cursor-grab",
              )}
              data-state={good === true ? "right" : good === false ? "wrong" : undefined}
              data-testid={`quiz-v2-sequence-${position}`}
            >
              <DragHandle />
              <span className="min-w-0 flex-1 text-lg font-semibold text-text">{items[itemIndex]}</span>
              {good === false && (
                <span className="inline-flex items-center gap-2 text-md font-semibold whitespace-nowrap text-err-ink">
                  Should be {shouldBe}
                </span>
              )}
              {good !== null && <VerdictBadge verdict={good ? "correct" : "wrong"} size={24} />}
              {!final && (
                <span className="flex">
                  {[-1, 1].map((step) => (
                    <button
                      key={step}
                      type="button"
                      onClick={() => move(position, position + step)}
                      disabled={locked || position + step < 0 || position + step >= current.length}
                      aria-label={`Move “${items[itemIndex]}” ${step < 0 ? "up" : "down"}`}
                      // 34x34, radius 9 (measured): no exact radius token, so
                      // rounded-md (10) is the nearest. Borderless, as drawn.
                      className="grid size-[34px] place-items-center rounded-md text-text hover:bg-bg-subtle disabled:text-ink-400 disabled:hover:bg-transparent"
                      data-testid={`quiz-v2-sequence-${step < 0 ? "up" : "down"}-${position}`}
                    >
                      <Chevron up={step < 0} />
                    </button>
                  ))}
                </span>
              )}
            </div>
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

// ── sort (§4.19) ───────────────────────────────────────────────────────────

const SORT_COLUMNS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-2",
  3: "grid-cols-3",
  4: "grid-cols-4",
};

export function SortQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const buckets = asArray(payload.buckets).map((b) => String(b ?? ""));
  const items = asArray(payload.items).map((i) => String(i ?? ""));
  const placed = asRecord(draft?.bucket_of);
  const final = isFinal(result);
  const keyBuckets = final ? keyIndices(result?.key?.bucket_of) : null;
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

  /** Whether one item sits where the key puts it. The grader's own mark for
   *  the item first (it is keyed by the item's text), then the key. */
  const goodOf = (index: number): boolean | null => {
    if (!final) return null;
    const part = parts?.[items[index]];
    if (typeof part === "boolean") return part;
    if (result?.outcome === "correct") return true;
    return keyBuckets ? keyBuckets[index] === placed[String(index)] : null;
  };

  const pool = items.filter((_item, index) => !isIndex(placed[String(index)]));
  const sorting = held !== null || drag.dragging !== null;

  return (
    <div
      className="flex flex-col gap-3.5"
      data-testid="quiz-v2-sort"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      <div className="flex min-h-12 flex-wrap items-center gap-2.5" role="group" aria-label="Items to sort">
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
                "inline-flex h-11 items-center rounded-quiz-key border-[1.5px] px-4 text-[15px] font-semibold text-text",
                q.raisedSm,
                held === index ? cn(TONE.sel, q.lifted) : TONE.plain,
              )}
              data-testid={`quiz-v2-sort-item-${index}`}
            >
              {item}
            </button>
          ),
        )}
        {pool.length === 0 && <span className="text-md text-text-muted">All items sorted.</span>}
      </div>
      <div className={cn("grid gap-3.5", SORT_COLUMNS[Math.min(4, Math.max(1, buckets.length))])}>
        {buckets.map((bucket, b) => (
          // The whole bucket takes a drop, and a click on its empty ground; the
          // name is the keyboard's (and a test's) target. A click on a chip
          // inside is the chip's own: it takes the chip OUT.
          <div
            key={b}
            {...drag.target(b)}
            role="group"
            aria-label={bucket}
            onClick={(e) => e.target === e.currentTarget && drop(b)}
            className={cn(
              "flex min-h-[210px] flex-col gap-2 rounded-lg border-2 border-dashed p-3.5 transition-colors",
              drag.over === b
                ? "border-solid border-accent bg-sap-100"
                : sorting
                  ? "border-accent bg-accent-soft"
                  : "border-border-strong bg-bg-panel/60",
              !locked && sorting && "cursor-pointer",
            )}
            data-testid={`quiz-v2-bucket-zone-${b}`}
          >
            <button
              type="button"
              onClick={() => drop(b)}
              aria-disabled={locked || !sorting || undefined}
              className="w-full text-left text-base font-bold text-text-dim"
              data-testid={`quiz-v2-bucket-${b}`}
            >
              {bucket}
              {held !== null && <span className="ml-1 text-xs font-normal text-text-muted">— put it here</span>}
            </button>
            {items.map((item, index) => {
              if (placed[String(index)] !== b) return null;
              const good = goodOf(index);
              return (
                <button
                  key={index}
                  type="button"
                  onClick={() => {
                    if (locked) return;
                    const next = { ...placed };
                    delete next[String(index)];
                    onDraft({ bucket_of: next });
                  }}
                  disabled={locked}
                  aria-label={`${item}, in ${bucket}.${good === null ? " Select to take it out." : good ? " Correct." : " Incorrect."}`}
                  data-state={good === true ? "right" : good === false ? "wrong" : undefined}
                  className={cn(
                    "flex min-h-[42px] items-center gap-2 rounded-md border-[1.5px] px-3 py-1.5 text-left text-base font-semibold text-text",
                    q.raisedSm,
                    good === true ? TONE.right : good === false ? TONE.wrong : TONE.plain,
                  )}
                  data-testid={`quiz-v2-sorted-${index}`}
                >
                  <span className="flex-1">{item}</span>
                  {good !== null && <VerdictBadge verdict={good ? "correct" : "wrong"} size={22} />}
                </button>
              );
            })}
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
  const final = isFinal(result);
  const keySpans = final ? keyIndices(result?.key?.spans) : null;
  const allRight = final && result?.outcome === "correct";

  const toggle = (index: number) => {
    if (locked) return;
    onDraft({
      spans: chosen.includes(index)
        ? chosen.filter((i) => i !== index)
        : [...chosen, index].sort((a, b) => a - b),
    });
  };

  return (
    <div
      className="flex flex-col gap-2"
      data-testid="quiz-v2-highlight"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      <p className="rounded-lg border border-border bg-bg-panel px-6 py-5 text-xl leading-9 text-text">
        {spans.map((span, index) => {
          const on = chosen.includes(index);
          const target = keySpans?.includes(index) ?? false;
          // chosen and in the key: right; chosen and not: wrong; in the key
          // and missed: shown by an underline, never by a fill.
          const state = !final
            ? null
            : on && (target || allRight)
              ? "right"
              : on && keySpans
                ? "wrong"
                : target && !on
                  ? "missed"
                  : null;
          return (
            <React.Fragment key={index}>
              <span
                role="button"
                tabIndex={locked ? -1 : 0}
                onClick={() => toggle(index)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    toggle(index);
                  }
                }}
                aria-pressed={on}
                aria-disabled={locked || undefined}
                data-state={state ?? undefined}
                className={cn(
                  // Inline, so a long sentence wraps with its highlight
                  // hugging each line rather than one block.
                  "rounded-xs px-1 py-0.5 [box-decoration-break:clone] transition-colors",
                  locked ? "cursor-default" : "cursor-pointer",
                  state === "right"
                    ? "bg-sap-200"
                    : state === "wrong"
                      ? "bg-err-soft"
                      : state === "missed"
                        ? "bg-quiz-right shadow-[inset_0_-2px_0_var(--positive)]"
                        : on
                          ? "bg-sap-100"
                          : !locked && "hover:bg-bg-subtle",
                )}
                data-testid={`quiz-v2-span-${index}`}
              >
                {span}
                {(state === "right" || state === "wrong") && (
                  <VerdictBadge
                    verdict={state === "right" ? "correct" : "wrong"}
                    size={16}
                    className="ml-1.5 inline-grid align-middle"
                  />
                )}
              </span>{" "}
            </React.Fragment>
          );
        })}
      </p>
      {!locked && <p className="text-xs text-text-muted">Select again to unselect.</p>}
    </div>
  );
}

export function highlightAnswered(draft: Draft): boolean {
  return (asArray(draft?.spans).filter(isIndex) as number[]).length > 0;
}
