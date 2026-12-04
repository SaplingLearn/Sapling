"use client";

/**
 * Recall types (Phase 3 step 5; spec §4.1–§4.4): mc, tf, fill, short.
 *
 * The four a student meets most, so the keyboard matters most here: a
 * practised student should be able to answer `mc` without reaching for the
 * mouse. Options are a radiogroup with a roving tab stop and arrow keys, and
 * 1–9 pick directly.
 *
 * `tf` is `mc` with two fixed options rather than its own widget — the
 * calculation variant puts a computed claim in the statement ("Each cell has
 * 3.2 pg of DNA after meiosis II") and the interaction is the same two
 * buttons either way.
 */

import React from "react";

import type { AnswerState } from "@/components/ui/AnswerOption";
import { AnswerOption } from "@/components/ui/AnswerOption";
import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, hasText, isIndex, letterFor } from "./contract";

// ── mc (§4.1) ──────────────────────────────────────────────────────────────

function optionsOf(payload: Record<string, unknown>): string[] {
  return asArray(payload.options).map((o) => String(o ?? ""));
}

/**
 * The state of one option once the answer is marked.
 *
 * Only after Check: before it, an option is `selected` or `default` and nothing
 * on screen says which is right. §9.2's rule — the key is shown with the
 * feedback, never before it.
 */
function optionState(
  index: number,
  picked: number[],
  locked: boolean,
  key: number[] | null,
): AnswerState {
  const chosen = picked.includes(index);
  if (!locked || key === null) return chosen ? "selected" : "default";
  if (key.includes(index)) return "correct";
  return chosen ? "chosen-wrong" : "muted";
}

function keyIndices(result: TypeProps["result"]): number[] | null {
  const correct = result?.key?.correct;
  if (typeof correct === "number") return [correct];
  if (Array.isArray(correct)) return correct.filter(isIndex) as number[];
  return null;
}

export function McQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const options = optionsOf(payload);
  const multi = payload.multi === true;
  const selected = draft?.selected;
  const picked = multi
    ? (asArray(selected).filter(isIndex) as number[])
    : isIndex(selected)
      ? [selected as number]
      : [];
  const key = keyIndices(result);
  const [focus, setFocus] = React.useState(0);

  const choose = (index: number) => {
    if (locked) return;
    if (!multi) {
      onDraft({ selected: index });
      return;
    }
    const next = picked.includes(index)
      ? picked.filter((i) => i !== index)
      : [...picked, index].sort((a, b) => a - b);
    onDraft({ selected: next });
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (locked || options.length === 0) return;
    const digit = Number(event.key);
    if (Number.isInteger(digit) && digit >= 1 && digit <= options.length) {
      event.preventDefault();
      setFocus(digit - 1);
      choose(digit - 1);
      return;
    }
    const step = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1
      : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1
        : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (focus + step + options.length) % options.length;
    setFocus(next);
    // Single-choice moves the selection with the focus, the way a native
    // radiogroup does. Multi only moves focus — arrowing through a
    // multi-select that ticked as it went would be unusable.
    if (!multi) choose(next);
  };

  return (
    <div
      role={multi ? "group" : "radiogroup"}
      aria-label={multi ? "Choose all that apply" : "Choose one"}
      className="flex flex-col gap-2"
      onKeyDown={onKeyDown}
      data-testid="quiz-v2-mc"
    >
      {options.map((text, index) => (
        <AnswerOption
          key={index}
          letter={letterFor(index)}
          text={text}
          state={optionState(index, picked, Boolean(locked), key)}
          checked={picked.includes(index)}
          disabled={locked}
          onSelect={() => {
            setFocus(index);
            choose(index);
          }}
          tabIndex={index === focus ? 0 : -1}
          testid={`quiz-v2-option-${index}`}
        />
      ))}
    </div>
  );
}

export function mcAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const selected = draft?.selected;
  if (payload.multi === true) {
    return asArray(selected).some(isIndex);
  }
  // `0` is option A. A truthiness test here is the bug that tells a student
  // who picked the first option that they have not answered.
  return isIndex(selected);
}

// ── tf (§4.2) ──────────────────────────────────────────────────────────────

const TF_OPTIONS = ["True", "False"];

export function TfQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const statement = String(payload.statement ?? "");
  const value = draft?.value;
  const picked = value === true ? 0 : value === false ? 1 : -1;
  const keyValue = result?.key?.value;
  const key = typeof keyValue === "boolean" ? [keyValue ? 0 : 1] : null;

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-tf">
      {statement && <p className="text-base text-text">{statement}</p>}
      <div role="radiogroup" aria-label="True or false" className="flex flex-col gap-2">
        {TF_OPTIONS.map((text, index) => (
          <AnswerOption
            key={text}
            letter={text[0]}
            text={text}
            state={optionState(index, picked >= 0 ? [picked] : [], Boolean(locked), key)}
            checked={picked === index}
            disabled={locked}
            onSelect={() => !locked && onDraft({ value: index === 0 })}
            tabIndex={index === Math.max(0, picked) ? 0 : -1}
            testid={`quiz-v2-tf-${index}`}
          />
        ))}
      </div>
    </div>
  );
}

export function tfAnswered(draft: Draft): boolean {
  return typeof draft?.value === "boolean";
}

// ── fill (§4.3) ────────────────────────────────────────────────────────────

interface BlankSegment {
  blank: string;
  width?: number;
}

function segmentsOf(payload: Record<string, unknown>): (string | BlankSegment)[] {
  return asArray(payload.segments).map((segment) => {
    if (typeof segment === "string") return segment;
    const record = asRecord(segment);
    const blank = record.blank;
    return typeof blank === "string" || typeof blank === "number"
      ? { blank: String(blank), width: typeof record.width === "number" ? record.width : undefined }
      : "";
  });
}

export function blankIds(payload: Record<string, unknown>): string[] {
  return segmentsOf(payload)
    .filter((s): s is BlankSegment => typeof s !== "string")
    .map((s) => s.blank);
}

export function FillQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const segments = segmentsOf(payload);
  const blanks = asRecord(draft?.blanks);
  const parts = result?.parts ?? null;

  const set = (id: string, value: string) => {
    if (locked) return;
    onDraft({ blanks: { ...blanks, [id]: value } });
  };

  return (
    <p
      className="flex flex-wrap items-baseline gap-x-1.5 gap-y-2 text-base leading-8 text-text"
      data-testid="quiz-v2-fill"
    >
      {segments.map((segment, i) =>
        typeof segment === "string" ? (
          <span key={i}>{segment}</span>
        ) : (
          <input
            key={i}
            type="text"
            // §4.3 marks each blank on its own, so each gets its own label
            // rather than one for the sentence: a screen reader on blank 3
            // of 4 should say which one it is.
            aria-label={`Blank ${i + 1}`}
            value={String(blanks[segment.blank] ?? "")}
            onChange={(e) => set(segment.blank, e.target.value)}
            disabled={locked}
            // Runtime: the payload's own width hint for this blank.
            style={segment.width ? { width: `${segment.width}ch` } : undefined}
            className={cn(
              "min-w-[6ch] rounded-xs border-b-2 bg-transparent px-1 text-center text-text outline-none",
              "focus-visible:border-accent",
              parts?.[segment.blank] === true
                ? "border-accent"
                : parts?.[segment.blank] === false
                  ? "border-err"
                  : "border-border",
            )}
            data-testid={`quiz-v2-blank-${segment.blank}`}
          />
        ),
      )}
    </p>
  );
}

export function fillAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const ids = blankIds(payload);
  if (ids.length === 0) return false;
  const blanks = asRecord(draft?.blanks);
  // EVERY blank, not any: §4.3 marks them separately, and a student who
  // submits with one empty loses that mark for nothing. Check staying dark
  // is the prompt to go back and finish it.
  return ids.every((id) => hasText(blanks[id]));
}

// ── short (§4.4) ───────────────────────────────────────────────────────────

export function wordCount(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

export function ShortQuestion({ payload, draft, onDraft, locked }: TypeProps) {
  const maxWords = typeof payload.max_words === "number" ? payload.max_words : null;
  const text = typeof draft?.text === "string" ? draft.text : "";
  const words = wordCount(text);
  const over = maxWords !== null && words > maxWords;

  return (
    <div className="flex flex-col gap-1.5" data-testid="quiz-v2-short">
      <textarea
        value={text}
        onChange={(e) => !locked && onDraft({ text: e.target.value })}
        disabled={locked}
        rows={3}
        aria-label="Your answer"
        aria-describedby={maxWords !== null ? "quiz-v2-short-count" : undefined}
        className="w-full rounded-sm border border-border bg-bg-panel p-2 text-base text-text outline-none focus-visible:border-accent"
        data-testid="quiz-v2-short-input"
      />
      {maxWords !== null && (
        <p
          id="quiz-v2-short-count"
          // Over the suggested length is NOT an error — §4.4 grades the
          // answer, not its length, and a hard stop would lose a student's
          // sentence mid-thought. It is a nudge, in the dim colour.
          className={cn("text-xs", over ? "text-text-dim" : "text-text-muted")}
          data-testid="quiz-v2-short-words"
        >
          {words} / {maxWords} words{over ? " — a bit long, but it will still be marked" : ""}
        </p>
      )}
    </div>
  );
}

export function shortAnswered(draft: Draft): boolean {
  return hasText(draft?.text);
}
