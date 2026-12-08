"use client";

/**
 * `connect` (§4.12): two columns of the app's buttons with a curved line from
 * each item to its match, every pair in its own colour, and a dot of that
 * colour on both ends.
 *
 * The interaction is unchanged: click an item, then its match, or drag one onto
 * the other; both go through the same `pair`. What changed is what a pair looks
 * like, and what the marked answer shows:
 *
 * - while answering, and on a first (retryable) miss, the pairs are the
 *   student's own colours and nothing says which are right;
 * - on the final Check the right pairs turn green with their line, the wrong
 *   ones coral.
 */

import React from "react";

import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

import { quizStyles as q } from "../kit";
import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, isIndex } from "./contract";
import { answerTone } from "./TypeDTone";
import { useDragDrop } from "./useDragDrop";

/** One colour per pair, from the app's chart tokens. */
const PAIR_COLORS = [
  "var(--c-sage)",
  "var(--c-sky)",
  "var(--c-amber)",
  "var(--c-plum)",
  "var(--c-teal)",
  "var(--c-rose)",
];

/** A key's height and the gap between keys, in px; the line geometry is
 *  computed from them so the curves leave from the middle of each key. */
const ROW = 48;
const GAP = 12;

const pairColor = (index: number) => PAIR_COLORS[index % PAIR_COLORS.length];

type Mark = "right" | "wrong" | "none";

/** A key's tone by its mark. Both columns are the student's answer, so a
 *  locked key keeps its ink (`answerTone`). */
const markTone = (mark: Mark) => answerTone(mark === "none" ? "plain" : mark);

/** A key: the house button, 48px tall because the lines leave from the
 *  middle of each one (`ROW`). */
const KEY = "h-12 gap-3 text-left leading-tight";

export function ConnectQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const left = asArray(payload.left).map((s) => String(s ?? ""));
  const right = asArray(payload.right).map((s) => String(s ?? ""));
  const pairs = asRecord(draft?.pairs);
  const parts = result?.parts ?? null;
  const [held, setHeld] = React.useState<number | null>(null);

  const pair = (leftIndex: number, rightIndex: number) => {
    if (locked) return;
    onDraft({ pairs: { ...pairs, [String(leftIndex)]: rightIndex } });
    setHeld(null);
  };
  const drag = useDragDrop((source, target) => pair(source, Number(target)), !locked);

  const matchedBy = (rightIndex: number) =>
    left.findIndex((_item, i) => pairs[String(i)] === rightIndex);

  // Marks exist only on the final Check; a retryable miss hands down no result.
  const markOf = (leftIndex: number): Mark => {
    const marked = parts?.[String(leftIndex)];
    return marked === true ? "right" : marked === false ? "wrong" : "none";
  };

  const rows = Math.max(left.length, right.length);
  const height = Math.max(0, rows * ROW + (rows - 1) * GAP);
  const centre = (index: number) => index * (ROW + GAP) + ROW / 2;

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-connect">
      <div className="grid grid-cols-[minmax(0,1fr)_clamp(--spacing(24),26%,--spacing(65))_minmax(0,1fr)]">
        <div className="flex flex-col gap-3" role="group" aria-label="Items">
          {left.map((item, index) => {
            const mark = markOf(index);
            const done = isIndex(pairs[String(index)]);
            return (
              <Button
                key={index}
                {...drag.source(index)}
                onClick={() => !locked && setHeld(held === index ? null : index)}
                disabled={locked}
                aria-pressed={held === index}
                aria-label={
                  done
                    ? `${item}, paired with ${right[pairs[String(index)] as number]}`
                    : `${item}, not paired`
                }
                data-mark={mark}
                data-paired={done ? "true" : "false"}
                className={cn(
                  KEY,
                  "justify-between",
                  q.raisedSm,
                  held === index ? cn(answerTone("sel"), q.lifted) : markTone(mark),
                )}
                data-testid={`quiz-v2-connect-left-${index}`}
              >
                <span className="min-w-0 overflow-hidden">{item}</span>
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2.5 shrink-0 rounded-full",
                    !done && "border border-border-strong",
                  )}
                  style={done ? { background: pairColor(index) } : undefined}
                />
              </Button>
            );
          })}
        </div>
        <svg
          viewBox={`0 0 100 ${height || 1}`}
          preserveAspectRatio="none"
          aria-hidden="true"
          className="h-full w-full"
          data-testid="quiz-v2-connect-lines"
          style={{ height }}
        >
          {left.map((_item, index) => {
            const target = pairs[String(index)];
            if (!isIndex(target)) return null;
            const mark = markOf(index);
            const from = centre(index);
            const to = centre(target as number);
            return (
              <path
                key={index}
                d={`M0 ${from} C 50 ${from}, 50 ${to}, 100 ${to}`}
                fill="none"
                strokeWidth={3}
                strokeLinecap="round"
                vectorEffect="non-scaling-stroke"
                stroke={
                  mark === "right"
                    ? "var(--positive)"
                    : mark === "wrong"
                      ? "var(--state-struggle)"
                      : pairColor(index)
                }
                data-mark={mark}
                data-testid={`quiz-v2-connect-line-${index}`}
              />
            );
          })}
        </svg>
        <div className="flex flex-col gap-3" role="group" aria-label="Matches">
          {right.map((option, index) => {
            const owner = matchedBy(index);
            const mark = owner >= 0 ? markOf(owner) : "none";
            return (
              <Button
                key={index}
                {...drag.target(index)}
                onClick={() => held !== null && pair(held, index)}
                disabled={locked || held === null}
                aria-label={`Match with ${option}`}
                data-mark={mark}
                className={cn(
                  KEY,
                  q.raisedSm,
                  drag.over === index ? cn(answerTone("sel"), q.lifted) : markTone(mark),
                  // Not a target until an item is held: a quieter ink, never
                  // a fade, so the match can still be read.
                  held === null && !locked && owner < 0 && "disabled:text-text-dim",
                )}
                data-testid={`quiz-v2-connect-right-${index}`}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "size-2.5 shrink-0 rounded-full",
                    owner < 0 && "border border-border-strong",
                  )}
                  style={owner >= 0 ? { background: pairColor(owner) } : undefined}
                />
                <span className="min-w-0 overflow-hidden">{option}</span>
              </Button>
            );
          })}
        </div>
      </div>
      {!locked && (
        <p className="text-xs text-text-muted" data-testid="quiz-v2-connect-how">
          {held === null ? "Click an item, then its match." : `Matching “${left[held]}”.`}
        </p>
      )}
    </div>
  );
}

export function connectAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const left = asArray(payload.left);
  if (left.length === 0) return false;
  const pairs = asRecord(draft?.pairs);
  // Every row: §4.12 scores right/len, so a blank row is a lost mark and
  // Check staying dark is the prompt to finish.
  return left.every((_item, index) => isIndex(pairs[String(index)]));
}
