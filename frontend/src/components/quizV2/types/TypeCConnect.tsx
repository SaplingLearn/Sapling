"use client";

/**
 * `connect` (§4.12): two columns of the app's buttons with a curved line from
 * each item to its match, every pair in its own colour, and a dot of that
 * colour on both ends.
 *
 * Click an item, then its match, or drag one onto the other; both go through
 * the same `pair`. What a pair looks like, and what the marked answer shows:
 *
 * - while answering, and on a first (retryable) miss, the pairs are the
 *   student's own colours and nothing says which are right;
 * - on the final Check the right pairs turn green with their line, the wrong
 *   ones coral, and the pairs that were wrong are listed with their matches.
 *
 * The keys are as tall as their text needs, so a long match wraps on a
 * phone instead of being cut off. The lines are drawn from where the keys
 * actually are: their centres are measured, and measured again whenever one
 * changes size.
 */

import React from "react";

import { Button } from "@/components/ui";
import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, isIndex } from "./contract";
import { Held, Instruction, Reveal, RevealList, TypeRoot } from "./shared";
import { STROKE_TONE, VerdictMark, answerTone, partMark, verdictOfMark, type Verdict } from "./tone";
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

const pairColor = (index: number) => PAIR_COLORS[index % PAIR_COLORS.length];

/** A key's least height and the gap between keys, in px: where the lines
 *  are drawn before the keys have been measured. */
const ROW = 48;
const GAP = 12;

/** A key: the house button, at least 48px tall, its text wrapping. */
const KEY = "min-h-12 w-full gap-2 text-left leading-tight";

interface Anchors {
  left: number[];
  right: number[];
  height: number;
}

/**
 * Where each key's vertical centre is, measured from the top of the board,
 * so a line leaves from the middle of its key whatever height the key
 * wrapped to. Measured by a `ResizeObserver`, which also reports once when
 * it starts watching.
 */
function useAnchors(count: number) {
  const boardRef = React.useRef<HTMLDivElement>(null);
  const [anchors, setAnchors] = React.useState<Anchors | null>(null);

  React.useEffect(() => {
    const board = boardRef.current;
    if (!board || typeof ResizeObserver === "undefined") return undefined;
    const keys = (side: string) => Array.from(board.querySelectorAll(`[data-side="${side}"]`));
    const measure = () => {
      const box = board.getBoundingClientRect();
      const centre = (key: Element) => {
        const at = key.getBoundingClientRect();
        return at.top - box.top + at.height / 2;
      };
      setAnchors({ left: keys("left").map(centre), right: keys("right").map(centre), height: box.height });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(board);
    [...keys("left"), ...keys("right")].forEach((key) => observer.observe(key));
    return () => observer.disconnect();
  }, [count]);

  const fallback = (index: number) => index * (ROW + GAP) + ROW / 2;
  return {
    boardRef,
    height: anchors?.height || Math.max(1, count * ROW + (count - 1) * GAP),
    leftAt: (index: number) => anchors?.left[index] ?? fallback(index),
    rightAt: (index: number) => anchors?.right[index] ?? fallback(index),
  };
}

/** The end of a pair: its colour once paired, an empty ring until then. */
function PairDot({ color }: { color: string | null }) {
  return (
    <span
      aria-hidden="true"
      className={cn("size-2.5 shrink-0 rounded-full", color === null && "border border-border-strong")}
      // Runtime: the pair's own colour.
      style={color === null ? undefined : { background: color }}
    />
  );
}

export function ConnectQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const left = asArray(payload.left).map((s) => String(s ?? ""));
  const right = asArray(payload.right).map((s) => String(s ?? ""));
  const pairs = asRecord(draft?.pairs);
  const keyPairs = asArray(result?.key?.pairs);
  const [held, setHeld] = React.useState<number | null>(null);
  const { boardRef, height: boardHeight, leftAt, rightAt } = useAnchors(Math.max(left.length, right.length));

  const pair = (leftIndex: number, rightIndex: number) => {
    if (locked) return;
    onDraft({ pairs: { ...pairs, [String(leftIndex)]: rightIndex } });
    setHeld(null);
  };
  const drag = useDragDrop((source, target) => pair(source, Number(target)), !locked);

  const matchedBy = (rightIndex: number) =>
    left.findIndex((_item, i) => pairs[String(i)] === rightIndex);

  // Marks exist only on the final Check; a retryable miss hands down no
  // result. The grader's own mark for the pair first (it names a pair by
  // its item), then the key.
  const verdictOf = (leftIndex: number): Verdict | null => {
    if (!result) return null;
    const marked = verdictOfMark(partMark(result.parts, left[leftIndex], String(leftIndex)));
    if (marked) return marked;
    if (result.outcome === "correct") return "right";
    const expected = keyPairs[leftIndex];
    return isIndex(expected) ? (pairs[String(leftIndex)] === expected ? "right" : "wrong") : null;
  };

  const missed = left.flatMap((item, index) => {
    const expected = keyPairs[index];
    return verdictOf(index) === "wrong" && isIndex(expected)
      ? [{ index, item, match: right[expected as number] }]
      : [];
  });

  return (
    <TypeRoot testid="quiz-v2-connect">
      <Instruction testid="quiz-v2-connect-how">
        Select an item, then its match. You can also drag an item onto its match.
        <Held>{held === null || locked ? "" : ` Matching “${left[held]}”. Now select its match.`}</Held>
      </Instruction>
      <div className="@container w-full">
        <div ref={boardRef} className="flex items-start">
          <div className="flex min-w-0 flex-1 flex-col gap-3" role="group" aria-label="Items">
            {left.map((item, index) => {
              const verdict = verdictOf(index);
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
                  data-side="left"
                  data-mark={verdict ?? "none"}
                  data-paired={done ? "true" : "false"}
                  className={cn(KEY, answerTone(held === index ? "sel" : (verdict ?? "plain")))}
                  data-testid={`quiz-v2-connect-left-${index}`}
                >
                  <span className="min-w-0 flex-1 break-words">{item}</span>
                  {verdict ? <VerdictMark verdict={verdict} small /> : <PairDot color={done ? pairColor(index) : null} />}
                </Button>
              );
            })}
          </div>
          <div className="relative w-8 shrink-0 self-stretch @md:w-16">
            <svg
              viewBox={`0 0 100 ${boardHeight}`}
              preserveAspectRatio="none"
              aria-hidden="true"
              className="absolute inset-0 size-full"
              data-testid="quiz-v2-connect-lines"
            >
              {left.map((_item, index) => {
                const target = pairs[String(index)];
                if (!isIndex(target)) return null;
                const verdict = verdictOf(index);
                const from = leftAt(index);
                const to = rightAt(target as number);
                return (
                  <path
                    key={index}
                    d={`M0 ${from} C 50 ${from}, 50 ${to}, 100 ${to}`}
                    fill="none"
                    strokeWidth={3}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    className={verdict ? STROKE_TONE[verdict] : undefined}
                    // Runtime: an unmarked pair's line is the pair's colour.
                    stroke={verdict ? undefined : pairColor(index)}
                    data-mark={verdict ?? "none"}
                    data-testid={`quiz-v2-connect-line-${index}`}
                  />
                );
              })}
            </svg>
          </div>
          <div className="flex min-w-0 flex-1 flex-col gap-3" role="group" aria-label="Matches">
            {right.map((option, index) => {
              const owner = matchedBy(index);
              const verdict = owner >= 0 ? verdictOf(owner) : null;
              return (
                <Button
                  key={index}
                  {...drag.target(index)}
                  onClick={() => held !== null && pair(held, index)}
                  disabled={locked || held === null}
                  aria-label={`Match with ${option}`}
                  data-side="right"
                  data-mark={verdict ?? "none"}
                  className={cn(
                    KEY,
                    answerTone(drag.over === index ? "sel" : (verdict ?? "plain")),
                    // Not a target until an item is held: a quieter ink, never
                    // a fade, so the match can still be read.
                    held === null && !locked && owner < 0 && "disabled:text-text-dim",
                  )}
                  data-testid={`quiz-v2-connect-right-${index}`}
                >
                  <PairDot color={owner >= 0 ? pairColor(owner) : null} />
                  <span className="min-w-0 flex-1 break-words">{option}</span>
                </Button>
              );
            })}
          </div>
        </div>
      </div>
      {missed.length > 0 && (
        <Reveal label="Correct matches" testid="quiz-v2-connect-answer">
          <RevealList>
            {missed.map((row) => (
              <li key={row.index}>
                {row.item} → {row.match}
              </li>
            ))}
          </RevealList>
        </Reveal>
      )}
    </TypeRoot>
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
