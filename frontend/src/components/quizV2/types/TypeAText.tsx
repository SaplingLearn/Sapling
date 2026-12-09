"use client";

/**
 * The written-answer surface the recall, exam and concept types share: the
 * `short`, `scenario`, `explain` and `flaw` boxes, a case's written parts
 * and the dialogue's reply.
 *
 * The box is the app's learner-facing answer field (`FIELD_CLASS`, the one
 * the Tutor's question cards use). What it adds to the field:
 *
 * - **The 2,000-character cap** (takeover §10b). The server clips at the same
 *   number, so a longer paste used to be accepted on screen and quietly cut on
 *   the wire; here the box refuses it, and says so when the student is close.
 * - **The counter**: "12 words", right-aligned under the box.
 * - **Marked in place.** After the final Check the border takes the verdict's
 *   colour and the verdict is written under the box. Before that (and on a
 *   first, retryable miss) the box shows the answer as the student left it
 *   and nothing else: `mark` is only ever set from a result, and a result is
 *   only handed down once the key may be shown.
 *
 * A submitted answer is `readOnly`, not `disabled`: it is what the student is
 * being marked on, so it keeps its ink and can still be selected and read.
 * `disabled` is for a box that cannot be written in yet.
 */

import React from "react";

import { FIELD_CLASS } from "@/components/learn/loopShared";
import { fieldClass } from "@/components/ui";
import { cn } from "@/lib/cn";

import { asArray, asRecord } from "./contract";
import type { TypeProps } from "./contract";
import { MarkSlot, FIELD_TONE, VerdictLine, partMark, verdictOf, verdictOfMark, type Verdict } from "./tone";
import { Note, PartLabel, QuietBox, Reveal, wordCount } from "./shared";

/** Takeover §10b; the server's `MAX_TEXT_CHARS`. */
export const MAX_CHARS = 2000;

/** Warn from here: 90% of the cap. */
const NEAR_CAP = 1800;

export type Mark = Verdict | null;

/** How the whole answer was marked, for a box that is one answer. */
export const markOf = verdictOf;

export function clipChars(text: string): string {
  return text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) : text;
}

/** A field's border by how it was marked. The border carries the verdict
 *  and nothing else about the field changes. */
export function markClass(mark: Mark): string {
  return FIELD_TONE[mark ?? "plain"];
}

/** A field that cannot be used yet: the house's muted inks, never a fade. */
const UNAVAILABLE =
  "disabled:cursor-not-allowed disabled:bg-bg-subtle disabled:text-ink-400 disabled:placeholder:text-ink-400";

/** A small field inside a line of text or beside a label (a blank, a number,
 *  a table cell): the app's own (`ui/field`), with the answer's ink.
 *
 *  Its height and line height are its own. Left to inherit, a blank inside a
 *  sentence took the sentence's tall line and stood 56px beside the 36px
 *  fields of every other type, and a number stood 2px short of its unit's
 *  select. */
export const INLINE_FIELD = cn(
  fieldClass,
  // 36px, and `shared.AnswerSelect` sets the same on its button.
  "h-9 leading-normal text-text placeholder:text-text-muted",
  UNAVAILABLE,
);

/** What the counter says, and whether it is a nudge (quieter) rather than a tally. */
function counterText(
  words: number,
  minWords: number | null,
  maxWords: number | null,
): string {
  const count = `${words} ${words === 1 ? "word" : "words"}`;
  if (minWords !== null && words > 0 && words < minWords) {
    const more = minWords - words;
    return `${count} · ${more} more word${more === 1 ? "" : "s"} before you can check`;
  }
  if (maxWords !== null) {
    const over = words > maxWords;
    return `${words} / ${maxWords} words${over ? " — a bit long, but it will still be marked" : ""}`;
  }
  return count;
}

export function charsText(length: number): string {
  const cap = MAX_CHARS.toLocaleString("en-US");
  return length >= MAX_CHARS
    ? `${cap} characters, the most one answer can hold`
    : `${length.toLocaleString("en-US")} / ${cap} characters`;
}

/** "1,850 / 2,000 characters", shown only from 90% of the cap. */
export function CharsNote({ length, testid }: { length: number; testid: string }) {
  if (length < NEAR_CAP) return null;
  const atCap = length >= MAX_CHARS;
  return (
    <span
      className={cn("text-sm", atCap ? "font-semibold text-text" : "text-text-muted")}
      data-testid={testid}
      data-at-cap={atCap ? "true" : "false"}
    >
      {charsText(length)}
    </span>
  );
}

export interface WrittenBoxProps {
  value: string;
  onChange: (value: string) => void;
  /** Submitted: the answer can be read and no longer changed. */
  locked?: boolean;
  /** Not available yet (a fix before its line is chosen). */
  disabled?: boolean;
  label: string;
  testid: string;
  /** The textarea's id, where a visible `<label>` names it. */
  id?: string;
  rows?: number;
  /** §4.4: a suggested length. A nudge, never a limit. */
  maxWords?: number | null;
  /** §4.8/§4.11: words before Check lights up, shown as "N more words". */
  minWords?: number | null;
  placeholder?: string;
  mark?: Mark;
  /** No word count under a one-line answer. */
  counter?: boolean;
  onKeyDown?: (event: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  className?: string;
}

export function WrittenBox({
  value,
  onChange,
  locked = false,
  disabled = false,
  label,
  testid,
  id,
  rows = 3,
  maxWords = null,
  minWords = null,
  placeholder,
  mark = null,
  counter = true,
  onKeyDown,
  className,
}: WrittenBoxProps) {
  const noteId = `${testid}-note`;
  const showCount = counter || minWords !== null || maxWords !== null;

  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <textarea
        id={id}
        value={value}
        onChange={(e) => !locked && onChange(clipChars(e.target.value))}
        onKeyDown={onKeyDown}
        readOnly={locked}
        disabled={disabled}
        maxLength={MAX_CHARS}
        rows={rows}
        // A visible label, where there is one, names the box.
        aria-label={id ? undefined : label}
        aria-describedby={showCount ? noteId : undefined}
        placeholder={placeholder}
        data-locked={locked ? "true" : "false"}
        data-mark={mark ?? "none"}
        className={cn(FIELD_CLASS, "text-text placeholder:text-text-muted", UNAVAILABLE, markClass(mark))}
        data-testid={`${testid}-input`}
      />
      {(showCount || mark) && (
        <div className="flex min-h-5 items-center justify-between gap-3">
          <span>{mark && <VerdictLine verdict={mark} testid={`${testid}-verdict`} />}</span>
          <span className="flex items-center gap-3">
            <CharsNote length={value.length} testid={`${testid}-chars`} />
            {showCount && (
              // Neither state is an error: one is "not yet", the other is "a
              // bit long". §4 grades the answer, not its length.
              <Note id={noteId} testid={`${testid}-words`}>
                {counterText(wordCount(value), minWords, maxWords)}
              </Note>
            )}
          </span>
        </div>
      )}
    </div>
  );
}

/** The model answer, shown under a written answer that was not right. */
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
    <Reveal label={label} testid={testid}>
      {text}
    </Reveal>
  );
}

/** The rubric under an explained answer: each criterion met or not, in place. */
export function RubricList({ result, testid }: { result: TypeProps["result"]; testid: string }) {
  const rubric = asArray(result?.key?.rubric)
    .map((row, index) => {
      const record = asRecord(row);
      const text = typeof row === "string" ? row : String(record.criterion ?? "");
      return { id: String(record.id ?? index), text };
    })
    .filter((row) => row.text);
  if (!result || rubric.length === 0) return null;
  // Whichever way the grader keyed the criterion.
  const marks = rubric.map((row, index) => partMark(result.parts, row.id, row.text, String(index)));
  // The mark's column is held only when some criterion has a mark to put
  // in it. With none marked, the empty column pushed every criterion 30px
  // in from its own heading.
  const marked = marks.some((met) => met !== undefined);
  return (
    <QuietBox className="flex flex-col gap-2" data-testid={testid}>
      <PartLabel>Rubric</PartLabel>
      <ul className={cn("m-0 flex flex-col gap-2", marked ? "list-none p-0" : "list-disc pl-5")}>
        {rubric.map((row, index) => {
          const met = marks[index];
          return (
            <li
              key={row.id}
              className={cn("text-base text-text", marked && "flex items-start gap-2")}
              data-testid={`${testid}-${index}`}
              data-met={met === undefined ? "unknown" : met ? "true" : "false"}
            >
              {marked && <MarkSlot verdict={verdictOfMark(met)} />}
              {row.text}
            </li>
          );
        })}
      </ul>
    </QuietBox>
  );
}

/** The scenario, case or source a question hangs off: material to read. */
export function StemBox({ text, testid }: { text: string; testid?: string }) {
  if (!text) return null;
  return (
    <QuietBox className="text-base leading-relaxed text-text" data-testid={testid ?? "quiz-v2-stem"}>
      {text}
    </QuietBox>
  );
}
