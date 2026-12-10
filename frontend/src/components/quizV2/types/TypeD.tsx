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
 * right. Only a `result` (the final feedback) marks the answer and shows the
 * right one.
 *
 * Every type here also has the same order on the card: the line saying what
 * to do, the things to move, where they go, and last the right answer. The
 * things to move keep their place once used, so nothing below them shifts
 * while a student is answering.
 *
 * Label, sketch and position live in their own files and are re-exported here,
 * so the registry's import does not change.
 */

import React from "react";

import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, isIndex } from "./contract";
import {
  DragHandle,
  EDGE_BOX,
  EdgeBox,
  Held,
  InlineToggle,
  Instruction,
  Note,
  Ordinal,
  PIECE_BOX,
  Reveal,
  RevealList,
  TypeRoot,
} from "./shared";
import {
  TEXT_TONE,
  TONE,
  VerdictMark,
  answerTone,
  isFinal,
  keyIndices,
  partMark,
  verdictOfMark,
  type Verdict,
} from "./tone";
import { useDragDrop } from "./useDragDrop";

export { LabelQuestion, labelAnswered } from "./TypeDLabel";
export { PositionQuestion, positionAnswered } from "./TypeDPosition";
export { SKETCH_SHAPES, SketchQuestion, sketchAnswered } from "./TypeDSketch";

// ── sequence and rank (§4.17) ──────────────────────────────────────────────

/** A move arrow's chevron. */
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

/** What the list is an order OF. A time order and a ranking are answered
 *  with the same moves, and a student still has to be told which this is:
 *  "first" means "happens first" in one and "comes top" in the other. */
export const SEQUENCE_HOW = {
  time: "Put these in the order they happen, first at the top. Drag a row, or use its arrows.",
  rank: "Rank these as the question asks, with number 1 at the top. Drag a row, or use its arrows.",
};

export function SequenceQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const items = asArray(payload.items).map((i) => String(i ?? ""));
  const order = asArray(draft?.order).filter(isIndex) as number[];
  const current = order.length === items.length ? order : items.map((_item, i) => i);
  const final = isFinal(result);
  const keyOrder = final ? keyIndices(result?.key?.order) : null;
  const allRight = final && result?.outcome === "correct";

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

  // Right when the key puts this item here; the whole order is right when
  // the grader said so. Never decided before the key is revealed.
  const verdictAt = (position: number): Verdict | null => {
    if (!final) return null;
    if (allRight) return "right";
    return keyOrder ? (keyOrder[position] === current[position] ? "right" : "wrong") : null;
  };

  return (
    <TypeRoot>
      <Instruction testid="quiz-v2-sequence-how">
        {payload.rank === true ? SEQUENCE_HOW.rank : SEQUENCE_HOW.time}
      </Instruction>
      <ol
        className="m-0 flex list-none flex-col gap-3 p-0"
        data-testid="quiz-v2-sequence"
        data-locked={locked ? "true" : undefined}
        data-final={final ? "true" : undefined}
      >
        {current.map((itemIndex, position) => {
          const verdict = verdictAt(position);
          return (
            <li key={itemIndex} className="flex items-center gap-3">
              <Ordinal n={position + 1} />
              <div
                {...drag.source(position)}
                {...drag.target(position)}
                className={cn(
                  PIECE_BOX,
                  "min-h-12 flex-1 gap-3",
                  TONE[verdict ?? (drag.dragging === position ? "sel" : "plain")],
                  // The row being dragged over takes the accent edge, so the
                  // place a student is about to drop into is visible before
                  // they let go.
                  drag.over === position && "border-accent",
                  locked ? "cursor-default" : "cursor-grab",
                )}
                data-state={verdict ?? undefined}
                data-testid={`quiz-v2-sequence-${position}`}
              >
                <DragHandle />
                <span className="min-w-0 flex-1 text-base text-text">{items[itemIndex]}</span>
                {verdict && <VerdictMark verdict={verdict} />}
                {!final && (
                  <span className="flex shrink-0">
                    {[-1, 1].map((step) => (
                      <Button
                        key={step}
                        variant="ghost"
                        onClick={() => move(position, position + step)}
                        disabled={locked || position + step < 0 || position + step >= current.length}
                        aria-label={`Move “${items[itemIndex]}” ${step < 0 ? "up" : "down"}`}
                        // The app's icon button: a square ghost, 32px.
                        className="size-8 shrink-0 justify-center p-0"
                        data-testid={`quiz-v2-sequence-${step < 0 ? "up" : "down"}-${position}`}
                      >
                        <Chevron up={step < 0} />
                      </Button>
                    ))}
                  </span>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {final && !allRight && keyOrder && (
        <Reveal label="Correct order" testid="quiz-v2-sequence-answer">
          <RevealList ordered>
            {keyOrder.map((itemIndex) => (
              <li key={itemIndex}>{items[itemIndex]}</li>
            ))}
          </RevealList>
        </Reveal>
      )}
    </TypeRoot>
  );
}

export function sequenceAnswered(_draft: Draft, payload: Record<string, unknown>): boolean {
  // §4.17: the order it is shown in IS an answer — a student who thinks it
  // is already right should be able to say so. Check is lit from the start,
  // which surprises people, so the how-to preview says it outright.
  return asArray(payload.items).length > 0;
}

// ── sort (§4.19) ───────────────────────────────────────────────────────────

/** One column on a phone, two from 448px of card, and as many as there are
 *  buckets (up to four) from 672px. */
const SORT_COLUMNS: Record<number, string> = {
  1: "grid-cols-1",
  2: "grid-cols-1 @md:grid-cols-2",
  3: "grid-cols-1 @md:grid-cols-2 @2xl:grid-cols-3",
  4: "grid-cols-1 @md:grid-cols-2 @2xl:grid-cols-4",
};

export function SortQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const buckets = asArray(payload.buckets).map((b) => String(b ?? ""));
  const items = asArray(payload.items).map((i) => String(i ?? ""));
  const placed = asRecord(draft?.bucket_of);
  const final = isFinal(result);
  const keyBuckets = final ? keyIndices(result?.key?.bucket_of) : null;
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
  const verdictOf = (index: number): Verdict | null => {
    if (!final) return null;
    const marked = verdictOfMark(partMark(result?.parts, items[index]));
    if (marked) return marked;
    if (result?.outcome === "correct") return "right";
    return keyBuckets ? (keyBuckets[index] === placed[String(index)] ? "right" : "wrong") : null;
  };

  const sorting = held !== null || drag.dragging !== null;
  const inBucket = (b: number) => items.some((_item, index) => placed[String(index)] === b);
  const missed = items.flatMap((item, index) =>
    verdictOf(index) === "wrong" && keyBuckets && buckets[keyBuckets[index]] !== undefined
      ? [{ index, item, bucket: buckets[keyBuckets[index]] }]
      : [],
  );

  return (
    <TypeRoot testid="quiz-v2-sort" locked={locked} final={final}>
      <Instruction testid="quiz-v2-sort-how">
        Select an item, then the group it belongs in. You can also drag it there.
        <Held>{held === null || locked ? "" : ` Holding “${items[held]}”. Now select its group.`}</Held>
      </Instruction>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Items to sort">
        {items.map((item, index) => {
          const bucket = placed[String(index)];
          const used = isIndex(bucket);
          return (
            // A sorted item keeps its place here, with the button's own
            // unavailable look, so the groups below never jump up as the
            // list empties.
            <Button
              key={index}
              {...drag.source(index)}
              draggable={!locked && !used}
              onClick={() => !locked && setHeld(held === index ? null : index)}
              disabled={locked || used}
              aria-pressed={held === index}
              aria-label={used ? `${item}, sorted into ${buckets[bucket as number]}` : undefined}
              data-placed={used ? "true" : "false"}
              className={cn("min-h-10 text-left", held === index && answerTone("sel"))}
              data-testid={`quiz-v2-sort-item-${index}`}
            >
              {item}
            </Button>
          );
        })}
      </div>
      <div className="@container w-full">
        <div className={cn("grid gap-3", SORT_COLUMNS[Math.min(4, Math.max(1, buckets.length))])}>
          {buckets.map((bucket, b) => (
            // The whole bucket takes a drop, and a click on its empty ground;
            // the name is the keyboard's (and a test's) target. A click on a
            // chip inside is the chip's own: it takes the chip OUT.
            <div
              key={b}
              {...drag.target(b)}
              role="group"
              aria-label={bucket}
              onClick={(e) => e.target === e.currentTarget && drop(b)}
              className={cn(
                EDGE_BOX,
                "flex min-h-28 flex-col gap-2 transition-colors",
                drag.over === b
                  ? "border-accent bg-accent-soft"
                  : sorting
                    ? "border-accent"
                    : "border-dashed border-border-strong",
                !locked && sorting && "cursor-pointer",
              )}
              data-testid={`quiz-v2-bucket-zone-${b}`}
            >
              {/* Not a `Button`: it is the bucket's heading, which is also
                  where the keyboard drops, and it is `aria-disabled` whenever
                  nothing is held. The button's disabled look would grey a
                  name the student has to read. */}
              <button
                type="button"
                onClick={() => drop(b)}
                aria-disabled={locked || !sorting || undefined}
                aria-label={held === null ? bucket : `Put “${items[held]}” in ${bucket}`}
                className="label-micro flex min-h-8 w-full items-center text-left"
                data-testid={`quiz-v2-bucket-${b}`}
              >
                {bucket}
              </button>
              {/* An empty group says so: a dashed frame with only a name in
                  it read as a part of the page that had not loaded. The
                  line lets a press through to the group under it. */}
              {!inBucket(b) && (
                <Note className="pointer-events-none">
                  {locked ? "Nothing sorted here." : "Nothing here yet."}
                </Note>
              )}
              {items.map((item, index) => {
                if (placed[String(index)] !== b) return null;
                const verdict = verdictOf(index);
                return (
                  <Button
                    key={index}
                    onClick={() => {
                      if (locked) return;
                      const next = { ...placed };
                      delete next[String(index)];
                      onDraft({ bucket_of: next });
                    }}
                    disabled={locked}
                    aria-label={`${item}, in ${bucket}.${verdict === null ? " Select to take it out." : verdict === "right" ? " Correct." : " Incorrect."}`}
                    data-state={verdict ?? undefined}
                    className={cn("min-h-10 text-left", answerTone(verdict ?? "plain"))}
                    data-testid={`quiz-v2-sorted-${index}`}
                  >
                    <span className="min-w-0 flex-1">{item}</span>
                    {verdict && <VerdictMark verdict={verdict} small />}
                  </Button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      {missed.length > 0 && (
        <Reveal label="Correct groups" testid="quiz-v2-sort-answer">
          <RevealList>
            {missed.map((row) => (
              <li key={row.index}>
                {row.item} → {row.bucket}
              </li>
            ))}
          </RevealList>
        </Reveal>
      )}
    </TypeRoot>
  );
}

export function sortAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const items = asArray(payload.items);
  if (items.length === 0) return false;
  const placed = asRecord(draft?.bucket_of);
  return items.every((_item, index) => isIndex(placed[String(index)]));
}

// ── highlight (§4.20) ──────────────────────────────────────────────────────

type SpanState = Verdict | "missed" | null;

const SPAN_LOOK: Record<"right" | "wrong" | "part" | "missed", string> = {
  ...TEXT_TONE,
  // In the key and not chosen: an underline, never a fill, so it cannot be
  // mistaken for something the student selected.
  missed: "underline decoration-positive decoration-2 underline-offset-4",
};

/** The key's spans in words: sentences one to a line, and words joined into
 *  the runs they form in the text. */
function keyText(spans: string[], keySpans: number[], sentences: boolean): string[] {
  const sorted = [...keySpans].sort((a, b) => a - b).filter((i) => spans[i] !== undefined);
  if (sentences) return sorted.map((i) => spans[i]);
  const runs: string[][] = [];
  sorted.forEach((i, n) => {
    if (n === 0 || sorted[n - 1] !== i - 1) runs.push([]);
    runs[runs.length - 1].push(spans[i]);
  });
  return runs.map((run) => run.join(" "));
}

export function HighlightQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const sentences = asArray(payload.sentences).map((s) => String(s ?? ""));
  const tokens = asArray(payload.tokens).map((t) => String(t ?? ""));
  const spans = sentences.length > 0 ? sentences : tokens;
  const chosen = asArray(draft?.spans).filter(isIndex) as number[];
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

  // Chosen and in the key: right. Chosen and not: wrong. In the key and
  // missed: underlined.
  const stateOf = (index: number): SpanState => {
    if (!final) return null;
    const on = chosen.includes(index);
    const target = keySpans?.includes(index) ?? false;
    if (on) return target || allRight ? "right" : keySpans ? "wrong" : null;
    return target ? "missed" : null;
  };

  return (
    <TypeRoot testid="quiz-v2-highlight" locked={locked} final={final}>
      <Instruction>Select every part that answers the question. Select a part again to unselect it.</Instruction>
      <EdgeBox>
        <p className="m-0 text-base leading-8 text-text">
          {spans.map((span, index) => {
            const on = chosen.includes(index);
            const state = stateOf(index);
            return (
              <React.Fragment key={index}>
                <InlineToggle
                  pressed={on}
                  disabled={locked}
                  onToggle={() => toggle(index)}
                  state={state ?? undefined}
                  className={
                    state
                      ? SPAN_LOOK[state]
                      : on
                        ? "bg-accent-soft"
                        : locked
                          ? undefined
                          : "hover:bg-bg-subtle"
                  }
                  testid={`quiz-v2-span-${index}`}
                >
                  {span}
                  {state && state !== "missed" && (
                    <VerdictMark verdict={state} small className="ml-1.5 align-middle" />
                  )}
                  {state === "missed" && <span className="sr-only"> (missed)</span>}
                </InlineToggle>{" "}
              </React.Fragment>
            );
          })}
        </p>
      </EdgeBox>
      {final && !allRight && keySpans && (
        <Reveal testid="quiz-v2-highlight-answer">
          <RevealList>
            {keyText(spans, keySpans, sentences.length > 0).map((text, i) => (
              <li key={i}>{text}</li>
            ))}
          </RevealList>
        </Reveal>
      )}
    </TypeRoot>
  );
}

export function highlightAnswered(draft: Draft): boolean {
  return (asArray(draft?.spans).filter(isIndex) as number[]).length > 0;
}
