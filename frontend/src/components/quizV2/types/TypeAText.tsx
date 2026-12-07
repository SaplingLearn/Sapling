"use client";

/**
 * The written-answer surface the recall, exam and concept types share
 * (`Quiz Simulation.dc.html`: the `short`, `scenario`, `explain` and `flaw`
 * boxes), kept beside `TypeA` because `shared.tsx`'s `TextAnswer` is the
 * older, flat version other types still draw.
 *
 * What it adds over that one:
 *
 * - **The 2,000-character cap** (takeover §10b). The server clips at the same
 *   number, so a longer paste used to be accepted on screen and quietly cut on
 *   the wire; here the box refuses it, and says so when the student is close.
 * - **The counter the frame draws**: "12 words", right-aligned under the box.
 * - **Marked in place.** After the final Check the border turns green or coral
 *   by the outcome, and a wrong answer shows the model answer beneath it. Before
 *   that (and on a first, retryable miss) the box shows the answer as the
 *   student left it and nothing else: `mark` is only ever set from a result,
 *   and a result is only handed down once the key may be shown.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { VerdictBadge, quizStyles as s } from "../kit";
import { asArray, asRecord } from "./contract";
import type { TypeProps } from "./contract";
import { wordCount } from "./shared";

/** Takeover §10b; the server's `MAX_TEXT_CHARS`. */
export const MAX_CHARS = 2000;

/** Warn from here: 90% of the cap. */
const NEAR_CAP = 1800;

export type Mark = "right" | "wrong" | null;

/** How the whole answer was marked, for a box that is one answer. A partly
 *  right or ungraded answer is not coloured either way. */
export function markOf(result: TypeProps["result"]): Mark {
  if (!result) return null;
  if (result.outcome === "correct") return "right";
  if (result.outcome === "wrong") return "wrong";
  return null;
}

export function clipChars(text: string): string {
  return text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
}

const MARK_CLASS: Record<"right" | "wrong" | "none", string> = {
  right: "border-positive [--raise:var(--quiz-right-raise)]",
  wrong: "border-state-struggle [--raise:var(--quiz-wrong-raise)]",
  none: "border-border [--raise:var(--raise-neutral)]",
};

/** What the counter says, and whether it is a nudge (quieter) rather than a tally. */
function counterText(
  words: number,
  minWords: number | null,
  maxWords: number | null,
): { text: string; quiet: boolean } {
  const count = `${words} ${words === 1 ? "word" : "words"}`;
  if (minWords !== null && words > 0 && words < minWords) {
    const more = minWords - words;
    return {
      text: `${count} · ${more} more word${more === 1 ? "" : "s"} before you can check`,
      quiet: true,
    };
  }
  if (maxWords !== null) {
    const over = words > maxWords;
    return {
      text: `${words} / ${maxWords} words${over ? " — a bit long, but it will still be marked" : ""}`,
      quiet: over,
    };
  }
  return { text: count, quiet: false };
}

function charsText(length: number): string {
  const cap = MAX_CHARS.toLocaleString("en-US");
  return length >= MAX_CHARS
    ? `${cap} characters, the most one answer can hold`
    : `${length.toLocaleString("en-US")} / ${cap} characters`;
}

export interface WrittenBoxProps {
  value: string;
  onChange: (value: string) => void;
  locked?: boolean;
  label: string;
  testid: string;
  rows?: number;
  /** §4.4: a suggested length. A nudge, never a limit. */
  maxWords?: number | null;
  /** §4.8/§4.11: words before Check lights up, shown as "N more words". */
  minWords?: number | null;
  placeholder?: string;
  mark?: Mark;
  /** The frame draws no counter on a one-line answer. */
  counter?: boolean;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  className?: string;
}

export function WrittenBox({
  value,
  onChange,
  locked = false,
  label,
  testid,
  rows = 3,
  maxWords = null,
  minWords = null,
  placeholder,
  mark = null,
  counter = true,
  onKeyDown,
  className,
}: WrittenBoxProps) {
  const words = wordCount(value);
  const { text: wordsText, quiet } = counterText(words, minWords, maxWords);
  const atCap = value.length >= MAX_CHARS;
  const noteId = `${testid}-note`;
  const showNote = counter || minWords !== null || maxWords !== null;

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <textarea
        value={value}
        onChange={(e) => !locked && onChange(clipChars(e.target.value))}
        onKeyDown={onKeyDown}
        disabled={locked}
        maxLength={MAX_CHARS}
        rows={rows}
        aria-label={label}
        aria-describedby={showNote ? noteId : undefined}
        placeholder={placeholder}
        data-locked={locked ? "true" : "false"}
        data-mark={mark ?? "none"}
        // A locked box keeps its ink: the first build greyed it on Check and
        // the answer the student was being marked on looked switched off.
        className={cn(
          "w-full resize-none rounded-quiz border bg-bg-panel px-4.5 py-3.5 text-lg leading-normal text-text outline-none",
          "placeholder:text-text-muted focus-visible:border-accent disabled:opacity-100",
          MARK_CLASS[mark ?? "none"],
          s.raised,
        )}
        data-testid={`${testid}-input`}
      />
      {showNote && (
        <div className="flex items-center justify-end gap-3">
          {value.length >= NEAR_CAP && (
            <span
              className={cn("text-xs", atCap ? "font-semibold text-text" : "text-text-dim")}
              data-testid={`${testid}-chars`}
              data-at-cap={atCap ? "true" : "false"}
            >
              {charsText(value.length)}
            </span>
          )}
          <p
            id={noteId}
            // Neither state is an error: one is "not yet", the other is "a
            // bit long". §4 grades the answer, not its length.
            className={cn("text-sm", quiet ? "text-text-dim" : "text-text-muted")}
            data-testid={`${testid}-words`}
          >
            {wordsText}
          </p>
        </div>
      )}
    </div>
  );
}

/** "Model answer: …", shown under a written answer that was not right. */
export function ModelAnswer({
  result,
  testid,
  field = "model_answer",
  label = "Model answer",
}: {
  result: TypeProps["result"];
  testid: string;
  field?: string;
  label?: string;
}) {
  const text = result?.key?.[field];
  if (!result || result.outcome === "correct" || typeof text !== "string" || !text.trim()) {
    return null;
  }
  return (
    <p className="text-base leading-relaxed font-bold text-accent" data-testid={testid}>
      {label}: {text}
    </p>
  );
}

/** Which criterion marks arrived, whichever way the grader keyed them. */
function criterionMark(
  parts: Record<string, boolean> | null | undefined,
  id: string,
  text: string,
  index: number,
): boolean | undefined {
  if (!parts) return undefined;
  return parts[id] ?? parts[text] ?? parts[String(index)];
}

/** The rubric card under an explained answer: met and unmet, in place. */
export function RubricList({ result, testid }: { result: TypeProps["result"]; testid: string }) {
  const rubric = asArray(result?.key?.rubric)
    .map((row, index) => {
      const record = asRecord(row);
      const text = typeof row === "string" ? row : String(record.criterion ?? "");
      return { id: String(record.id ?? index), text };
    })
    .filter((row) => row.text);
  if (!result || rubric.length === 0) return null;
  return (
    <div
      className="rounded-xl border border-border bg-bg-panel px-4 py-3.5"
      data-testid={testid}
    >
      <p className="mb-2.5 text-2xs font-semibold tracking-widest text-text-muted uppercase">
        Rubric
      </p>
      <ul className="flex flex-col gap-2">
        {rubric.map((row, index) => {
          const met = criterionMark(result.parts, row.id, row.text, index);
          return (
            <li
              key={row.id}
              className="flex items-center gap-2.5 text-base text-text"
              data-testid={`${testid}-${index}`}
              data-met={met === undefined ? "unknown" : met ? "true" : "false"}
            >
              {met === undefined ? (
                <span className="size-[22px] shrink-0 rounded-full border border-border-strong" />
              ) : (
                <VerdictBadge verdict={met ? "correct" : "wrong"} size={22} />
              )}
              {row.text}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The scenario, case or source a question hangs off, in the simulation's
 *  blue (`--info-soft`). `shared.tsx`'s `Stem` is the grey recessed one. */
export function StemBox({ text, testid }: { text: string; testid?: string }) {
  if (!text) return null;
  return (
    <div
      className="rounded-xl border border-border bg-info-soft px-5 py-3.5 text-lg leading-relaxed text-text"
      data-testid={testid ?? "quiz-v2-stem"}
    >
      {text}
    </div>
  );
}
