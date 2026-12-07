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

import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, hasText, isIndex } from "./contract";
import { quizStyles as s } from "../kit";
import { ChoiceGroup, wordCount } from "./shared";
import {
  MAX_CHARS,
  ModelAnswer,
  WrittenBox,
  clipChars,
  markOf,
  type Mark,
} from "./TypeAText";

export { wordCount };

/** A blank's border and raise by how it was marked. */
function markClass(mark: Mark): string {
  return mark === "right"
    ? "border-positive [--raise:var(--quiz-right-raise)]"
    : mark === "wrong"
      ? "border-state-struggle [--raise:var(--quiz-wrong-raise)]"
      : "border-border [--raise:var(--raise-neutral)]";
}

// ── mc (§4.1) ──────────────────────────────────────────────────────────────

function optionsOf(payload: Record<string, unknown>): string[] {
  return asArray(payload.options).map((o) => String(o ?? ""));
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
  // `selected` is a LIST on the wire whether or not the question takes
  // several answers — `mc`'s answer is `selected: list[int]`, and a single
  // choice is a list of one. Sending a bare index was rejected by the
  // server, so the commonest type in the catalog could not be answered at
  // all unless it happened to be multi-select.
  const picked = asArray(draft?.selected).filter(isIndex) as number[];

  const choose = (index: number) => {
    if (!multi) {
      onDraft({ selected: [index] });
      return;
    }
    const next = picked.includes(index)
      ? picked.filter((i) => i !== index)
      : [...picked, index].sort((a, b) => a - b);
    onDraft({ selected: next });
  };

  return (
    <ChoiceGroup
      options={options}
      picked={picked}
      onPick={choose}
      multi={multi}
      locked={locked}
      answerKey={keyIndices(result)}
      label={multi ? "Choose all that apply" : "Choose one"}
      testid="quiz-v2-mc"
      optionTestid="quiz-v2-option"
      // One to a row, 12 apart, however short the options are
      // (`choiceCols`, Quiz Simulation.dc.html:1504; :319).
      columns={1}
      gap={12}
    />
  );
}

export function mcAnswered(draft: Draft, _payload: Record<string, unknown>): boolean {
  // One list, single or multi: the wire has only one shape. `some(isIndex)`
  // and not a truthiness test, because `0` is option A — and "you have not
  // answered" to a student who picked the first option is the bug that
  // rule exists for.
  return asArray(draft?.selected).some(isIndex);
}

// ── tf (§4.2) ──────────────────────────────────────────────────────────────

const TF_OPTIONS = ["True", "False"];

export function TfQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const statement = String(payload.statement ?? "");
  const value = draft?.value;
  const picked = value === true ? [0] : value === false ? [1] : [];
  const keyValue = result?.key?.value;

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-tf">
      {statement && <p className="text-base text-text">{statement}</p>}
      <ChoiceGroup
        options={TF_OPTIONS}
        picked={picked}
        onPick={(index) => onDraft({ value: index === 0 })}
        locked={locked}
        answerKey={typeof keyValue === "boolean" ? [keyValue ? 0 : 1] : null}
        label="True or false"
        testid="quiz-v2-tf-options"
        // Side by side (`choiceCols`, :1504).
        columns={2}
        gap={12}
        // The options keep their original testids: they are the public
        // contract (docs/frontend-testids.md), and a journey that finds
        // `quiz-v2-tf-1` should keep finding it.
        optionTestid="quiz-v2-tf"
      />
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

/** The accepted answer for one blank, once the key is on screen. */
function blankAnswer(result: TypeProps["result"], id: string): string | null {
  const blank = asRecord(asRecord(result?.key?.blanks)[id]);
  const accepted = asArray(blank.accepted);
  return typeof accepted[0] === "string" ? accepted[0] : null;
}

export function FillQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const segments = segmentsOf(payload);
  const ids = blankIds(payload);
  const blanks = asRecord(draft?.blanks);
  const parts = result?.parts ?? null;
  const whole = markOf(result);

  const set = (id: string, value: string) => {
    if (locked) return;
    onDraft({ blanks: { ...blanks, [id]: clipChars(value) } });
  };
  // By blank id, then by position (the grader may label a part either way);
  // a single blank with no part marks takes the whole answer's.
  const markFor = (id: string): Mark => {
    if (!result) return null;
    const part = parts?.[id] ?? parts?.[String(ids.indexOf(id))];
    if (part === true) return "right";
    if (part === false) return "wrong";
    return ids.length === 1 ? whole : null;
  };
  // Only a blank marked wrong reveals what it should have said, and only
  // once the key is on screen (a retryable miss hands down no result).
  const reveals = ids
    .map((id, index) => ({ id, index, answer: markFor(id) === "wrong" ? blankAnswer(result, id) : null }))
    .filter((row) => row.answer);

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-fill">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-2 text-xl leading-10 text-text">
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
              maxLength={MAX_CHARS}
              placeholder="type here"
              data-locked={locked ? "true" : "false"}
              data-mark={markFor(segment.blank) ?? "none"}
              // The blank's own width hint, else the simulation's 200px.
              style={segment.width ? { width: `${segment.width}ch` } : undefined}
              className={cn(
                "h-12 w-50 min-w-[6ch] rounded-xl border bg-bg-panel px-3.5 text-xl font-semibold text-text outline-none",
                "placeholder:font-normal placeholder:text-text-muted focus-visible:border-accent disabled:opacity-100",
                markClass(markFor(segment.blank)),
                s.raisedSm,
              )}
              data-testid={`quiz-v2-blank-${segment.blank}`}
            />
          ),
        )}
      </p>
      {reveals.map((row) => (
        <p
          key={row.id}
          className="text-base font-bold text-accent"
          data-testid={`quiz-v2-blank-${row.id}-answer`}
        >
          {ids.length > 1 ? `Answer, blank ${row.index + 1}: ` : "Answer: "}
          {row.answer}
        </p>
      ))}
    </div>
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

export function ShortQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const maxWords = typeof payload.max_words === "number" ? payload.max_words : null;
  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-short">
      <WrittenBox
        value={typeof draft?.text === "string" ? draft.text : ""}
        onChange={(text) => onDraft({ text })}
        locked={locked}
        label="Your answer"
        testid="quiz-v2-short"
        // The frame's one-line box; two rows so a second sentence has
        // somewhere to go without a scrollbar.
        rows={2}
        maxWords={maxWords}
        counter={false}
        mark={markOf(result)}
      />
      <ModelAnswer result={result} testid="quiz-v2-short-model" />
    </div>
  );
}

export function shortAnswered(draft: Draft): boolean {
  return hasText(draft?.text);
}
