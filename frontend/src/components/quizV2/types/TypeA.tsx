"use client";

/**
 * Recall types (Phase 3 step 5; spec §4.1–§4.4): mc, tf, fill, short.
 *
 * The four a student meets most, so the keyboard matters most here: a
 * practised student should be able to answer `mc` without reaching for the
 * mouse. Options are one tab stop with the arrow keys inside it.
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
import { ChoiceGroup, Instruction, Reveal, RevealList, TypeRoot, wordCount } from "./shared";
import {
  INLINE_FIELD,
  MAX_CHARS,
  ModelAnswer,
  WrittenBox,
  clipChars,
  markClass,
  markOf,
  type Mark,
} from "./TypeAText";
import { VerdictMark, partMark, verdictOfMark } from "./tone";

export { wordCount };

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

/** Said once, above a multi-select: it is the only thing that tells a
 *  student this list takes more than one answer. */
export const SELECT_ALL = "Select all that apply.";

/** Text as it is compared: one case, single spaces. */
const said = (text: string) => text.trim().replace(/\s+/g, " ").toLowerCase();

/** Whether the prompt printed above already tells the student to select
 *  all that apply. The writer usually ends a multi-select's prompt with the
 *  phrase, and the line under it was then the same sentence twice. */
function promptSaysSelectAll(prompt: unknown): boolean {
  return typeof prompt === "string" && said(prompt).includes(said(SELECT_ALL).replace(/\.$/, ""));
}

export function McQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const options = optionsOf(payload);
  const multi = payload.multi === true;
  const hintId = React.useId();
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
    <TypeRoot>
      {multi && (
        // Read out as the group's name either way; drawn only when the
        // prompt has not already said it.
        <Instruction
          id={hintId}
          testid="quiz-v2-mc-multi"
          className={promptSaysSelectAll(payload.prompt) ? "sr-only" : undefined}
        >
          {SELECT_ALL}
        </Instruction>
      )}
      <ChoiceGroup
        options={options}
        picked={picked}
        onPick={choose}
        multi={multi}
        locked={locked}
        answerKey={keyIndices(result)}
        label="Choose one"
        // The visible line names a multi-select, so it is said once.
        labelledBy={multi ? hintId : undefined}
        testid="quiz-v2-mc"
        optionTestid="quiz-v2-option"
        // One to a row, however short the options are.
        columns={1}
      />
    </TypeRoot>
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

/** Whether the statement only repeats the prompt printed above it. */
function echoes(statement: string, prompt: unknown): boolean {
  return typeof prompt === "string" && said(prompt) === said(statement);
}

export function TfQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const statement = String(payload.statement ?? "");
  const value = draft?.value;
  const picked = value === true ? [0] : value === false ? [1] : [];
  const keyValue = result?.key?.value;

  return (
    <TypeRoot testid="quiz-v2-tf">
      {/* The statement is what is being judged, so it is shown, unless the
          prompt above already is that statement word for word. */}
      {statement && !echoes(statement, payload.prompt) && (
        <Instruction testid="quiz-v2-tf-statement">{statement}</Instruction>
      )}
      <ChoiceGroup
        options={TF_OPTIONS}
        picked={picked}
        onPick={(index) => onDraft({ value: index === 0 })}
        locked={locked}
        answerKey={typeof keyValue === "boolean" ? [keyValue ? 0 : 1] : null}
        label="True or false"
        testid="quiz-v2-tf-options"
        // Side by side where the card has the room.
        columns={2}
        // The options keep their original testids: they are the public
        // contract (docs/frontend-testids.md), and a journey that finds
        // `quiz-v2-tf-1` should keep finding it.
        optionTestid="quiz-v2-tf"
      />
    </TypeRoot>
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
  const whole = markOf(result);

  const set = (id: string, value: string) => {
    if (locked) return;
    onDraft({ blanks: { ...blanks, [id]: clipChars(value) } });
  };
  // By blank id, then by position (the grader may label a part either way).
  // With no part marks, a blank takes the whole answer's where that settles
  // it: one blank is the whole answer, and an answer marked right or wrong
  // outright is right or wrong in every blank.
  const markFor = (id: string): Mark => {
    if (!result) return null;
    const part = verdictOfMark(partMark(result.parts, id, String(ids.indexOf(id))));
    return part ?? (ids.length === 1 || whole !== "part" ? whole : null);
  };
  // A blank that was not right says what it should have been, and only once
  // the key is on screen (a retryable miss hands down no result).
  const reveals = ids
    .map((id, index) => ({
      id,
      index,
      answer: result && markFor(id) !== "right" ? blankAnswer(result, id) : null,
    }))
    .filter((row) => row.answer);

  return (
    <TypeRoot testid="quiz-v2-fill">
      {/* Prose with fields in it: the sentence wraps as a sentence, and each
          blank sits on the line it belongs to. The line is 44px, so the
          36px blanks of a wrapped sentence keep 8px between them. */}
      <p className="m-0 text-base leading-11 text-text">
        {segments.map((segment, i) => {
          if (typeof segment === "string") return <span key={i}>{segment}</span>;
          const mark = markFor(segment.blank);
          return (
            <span key={i} className="mx-1 inline-flex max-w-full items-center gap-1.5 align-middle">
              <input
                type="text"
                // §4.3 marks each blank on its own, so each gets its own label
                // rather than one for the sentence: a screen reader on blank 3
                // of 4 should say which one it is.
                aria-label={`Blank ${ids.indexOf(segment.blank) + 1}`}
                value={String(blanks[segment.blank] ?? "")}
                onChange={(e) => set(segment.blank, e.target.value)}
                readOnly={locked}
                maxLength={MAX_CHARS}
                placeholder="type here"
                data-locked={locked ? "true" : "false"}
                data-mark={mark ?? "none"}
                // Runtime: the blank's own width hint, in characters.
                style={segment.width ? { width: `${segment.width}ch` } : undefined}
                className={cn(
                  INLINE_FIELD,
                  // Its own width in the sentence, and the typed word a
                  // weight up so it reads as the answer.
                  "w-40 max-w-full min-w-16 font-semibold placeholder:font-normal",
                  markClass(mark),
                )}
                data-testid={`quiz-v2-blank-${segment.blank}`}
              />
              {mark && <VerdictMark verdict={mark} small />}
            </span>
          );
        })}
      </p>
      {reveals.length > 0 && (
        <Reveal testid="quiz-v2-fill-answer">
          {ids.length === 1 ? (
            <span data-testid={`quiz-v2-blank-${reveals[0].id}-answer`}>{reveals[0].answer}</span>
          ) : (
            <RevealList>
              {reveals.map((row) => (
                <li key={row.id} data-testid={`quiz-v2-blank-${row.id}-answer`}>
                  Blank {row.index + 1}: {row.answer}
                </li>
              ))}
            </RevealList>
          )}
        </Reveal>
      )}
    </TypeRoot>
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
    <TypeRoot testid="quiz-v2-short">
      <WrittenBox
        value={typeof draft?.text === "string" ? draft.text : ""}
        onChange={(text) => onDraft({ text })}
        locked={locked}
        label="Your answer"
        testid="quiz-v2-short"
        // Two rows, so a second sentence has somewhere to go.
        rows={2}
        maxWords={maxWords}
        counter={false}
        mark={markOf(result)}
      />
      <ModelAnswer result={result} testid="quiz-v2-short-model" />
    </TypeRoot>
  );
}

export function shortAnswered(draft: Draft): boolean {
  return hasText(draft?.text);
}
