"use client";

/**
 * Calculate-and-apply types (Phase 3 step 9; spec §4.22–§4.26):
 * calc, steps, manip, predict, build.
 *
 * These are the types where a student does arithmetic, and two decisions run
 * through all of them.
 *
 * **Nothing is computed here.** The answer is sent as the student typed it
 * and §5.2 parses it on the server — units, significant figures, tolerance.
 * A front end that "helpfully" normalised "3,5" or rounded to 2 d.p. would
 * be grading, quietly, in a second place that could disagree with the first.
 *
 * **Nothing is revealed early.** `manip` hides its simulated result until
 * feedback and `predict` hides its reveal until after the answer — those are
 * §4.24 and §4.25, and they are the whole point of those two types: a
 * student who sees the outcome first is not predicting anything.
 *
 * Every type here has the same three states. While the answer is being
 * checked, or after a first wrong attempt, it is `locked` with no `result`:
 * every input is locked, the answer stays as the student left it, and nothing
 * says what is right. Only a `result` (the final feedback) marks the answer
 * and shows the right one in place.
 */

import React from "react";

import { Button, fieldClass, type AnswerState } from "@/components/ui";
import { cn } from "@/lib/cn";

import { VerdictBadge, quizStyles as q } from "../kit";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, hasText, isIndex } from "./contract";
import { AnswerRow, AnswerRowMark } from "./OptionRow";
import { RAISE_PLAIN, answerTone, isFinal, keyIndices } from "./TypeDTone";
import { ANSWER_FIELD, MAX_CHARS } from "./TypeAText";

// ── calc (§4.22) ───────────────────────────────────────────────────────────

/** §4.22: work lines are stored and shown back, never graded. */
export const MAX_WORK_LINES = 8;

/** The working counts toward the same 2,000-character cap as a written answer
 *  (takeover §10b); the counter shows from here, as the written box's does. */
const NEAR_CAP = 1800;

/** The server's `Answer.value` is at most 128 characters. */
const MAX_VALUE_CHARS = 128;

/** A number or a unit: the app's field at the answer size, as wide as a
 *  figure needs rather than the row. */
const VALUE = cn(ANSWER_FIELD, "w-55 font-semibold");

/** The optional working: a toggle, then a box capped at the written-answer
 *  limit with its counter. Kept apart from the answer so each stays readable. */
function CalcWork({ work, onWork }: { work: string[]; onWork: (next: string[]) => void }) {
  const [showWork, setShowWork] = React.useState(work.length > 0);
  const workText = work.join("\n");
  const atCap = workText.length >= MAX_CHARS;
  return (
    <div className="flex flex-col gap-1.5">
      {showWork ? (
        <>
          <label className="text-xs text-text-muted" htmlFor="quiz-v2-calc-work">
            Your working — kept with your answer, not marked
          </label>
          <textarea
            id="quiz-v2-calc-work"
            value={workText}
            onChange={(e) => onWork(e.target.value.slice(0, MAX_CHARS).split("\n").slice(0, MAX_WORK_LINES))}
            maxLength={MAX_CHARS}
            rows={3}
            // The app's field, in the code face so a column of working lines up.
            className={cn(fieldClass, "px-3 py-2.5 font-code text-base text-text")}
            data-testid="quiz-v2-calc-work"
          />
          {workText.length >= NEAR_CAP && (
            <span
              className={cn("self-end text-xs", atCap ? "font-semibold text-text" : "text-text-dim")}
              data-testid="quiz-v2-calc-work-chars"
              data-at-cap={atCap ? "true" : "false"}
            >
              {atCap
                ? `${MAX_CHARS.toLocaleString("en-US")} characters, the most one answer can hold`
                : `${workText.length.toLocaleString("en-US")} / ${MAX_CHARS.toLocaleString("en-US")} characters`}
            </span>
          )}
        </>
      ) : (
        <Button
          variant="link"
          onClick={() => setShowWork(true)}
          className="self-start"
          data-testid="quiz-v2-calc-show-work"
        >
          <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M9 6l6 6-6 6" />
          </svg>
          Show your working (optional)
        </Button>
      )}
    </div>
  );
}

/** How a graded calc answer is marked: the number and the unit on their own
 *  (right number, wrong unit is a partly right answer, so the unit is what to
 *  look at), and the key's own answer when the student did not get it. All
 *  `undefined` / empty until the key is revealed. */
function calcMarks(result: TypeProps["result"]) {
  if (!isFinal(result)) {
    return { value: "", unit: "", valueState: undefined, unitState: undefined, answer: "" };
  }
  const outcome = result?.outcome;
  const valueRight = outcome === "correct" || outcome === "partial";
  const unitRight = outcome === "correct";
  const keyValue = result?.key?.value;
  const keyUnit = typeof result?.key?.unit === "string" ? result.key.unit : "";
  const hasKey = keyValue !== undefined && keyValue !== null;
  return {
    value: valueRight ? "border-positive" : "border-state-struggle",
    unit: unitRight ? "border-positive" : "border-state-struggle",
    valueState: valueRight ? "right" : "wrong",
    unitState: unitRight ? "right" : "wrong",
    answer: hasKey && outcome !== "correct" ? `${String(keyValue)}${keyUnit ? ` ${keyUnit}` : ""}` : "",
  };
}

export function CalcQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const units = asArray(payload.units).map((u) => String(u ?? ""));
  const allowWork = payload.allow_work === true;
  const value = typeof draft?.value === "string" ? draft.value : "";
  const unit = typeof draft?.unit === "string" ? draft.unit : "";
  const work = asArray(draft?.work).map((w) => String(w ?? ""));
  const final = isFinal(result);

  const patch = (next: Record<string, unknown>) => onDraft({ ...asRecord(draft), ...next });

  const marks = calcMarks(result);

  return (
    <div
      className="flex flex-col gap-3"
      data-testid="quiz-v2-calc"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          // `text`, not `number`: a number input silently drops what it
          // cannot parse, so "3.0e8" or a stray comma would vanish as the
          // student typed it and they would never know why. §5.2 parses it
          // on the server, where the rules are written down.
          inputMode="decimal"
          value={value}
          onChange={(e) => !locked && patch({ value: e.target.value })}
          disabled={locked}
          maxLength={MAX_VALUE_CHARS}
          aria-label="Your answer"
          className={cn(VALUE, marks.value)}
          data-state={marks.valueState}
          data-testid="quiz-v2-calc-value"
        />
        {units.length > 0 && (
          <select
            value={unit}
            onChange={(e) => !locked && patch({ unit: e.target.value })}
            disabled={locked}
            aria-label="Unit"
            // Matched to the value input beside it, as wide as its units.
            className={cn(VALUE, "w-auto", marks.unit)}
            data-state={marks.unitState}
            data-testid="quiz-v2-calc-unit"
          >
            <option value="">Unit…</option>
            {units.map((u) => (
              <option key={u} value={u}>
                {u}
              </option>
            ))}
          </select>
        )}
        {marks.answer && (
          // The right answer, in place, once the key is revealed.
          <span className="text-base font-semibold text-accent-ink" data-testid="quiz-v2-calc-answer">
            Answer: {marks.answer}
          </span>
        )}
      </div>
      {allowWork && !locked && (
        <CalcWork work={work} onWork={(next) => patch({ work: next })} />
      )}
      {locked && work.length > 0 && (
        <div className="rounded-md border border-border bg-bg-subtle p-3" data-testid="quiz-v2-calc-work-shown">
          <p className="mb-1 text-xs text-text-muted">Your working</p>
          <pre className="whitespace-pre-wrap font-code text-md text-text">{work.join("\n")}</pre>
        </div>
      )}
    </div>
  );
}

export function calcAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  if (!hasText(draft?.value)) return false;
  // §4.22 scores the right number with the wrong unit at half, so a unit is
  // part of the answer wherever the question offers one.
  return asArray(payload.units).length === 0 || hasText(draft?.unit);
}

// ── steps (§4.23) ──────────────────────────────────────────────────────────

interface Step {
  label: string;
  placeholder: string;
}

function stepsOf(payload: Record<string, unknown>): Step[] {
  return asArray(payload.steps).map((s) => {
    const row = asRecord(s);
    return { label: String(row.label ?? ""), placeholder: String(row.placeholder ?? "") };
  });
}

export function StepsQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const steps = stepsOf(payload);
  // The server's shape: `steps: list[str]`, one entry per step, in order.
  // The draft used to be a record keyed "0", "1", which parsed as nothing
  // at all — every Check on a `steps` item was refused.
  const values = asLines(draft?.steps, steps.length);
  const final = isFinal(result);
  const parts = result?.parts ?? null;
  const keySteps = final ? asArray(result?.key?.steps).map(asRecord) : [];

  return (
    <ol
      className="flex flex-col gap-2.5"
      data-testid="quiz-v2-steps"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      {steps.map((step, index) => {
        // The grader keys each step's mark by its label; never decided before
        // the key is revealed.
        const part = parts?.[step.label] ?? parts?.[String(index)];
        const good = !final ? null : typeof part === "boolean" ? part : result?.outcome === "correct" ? true : null;
        const note =
          good === false
            ? [keySteps[index]?.show ?? keySteps[index]?.value, keySteps[index]?.why]
                .filter((t): t is string => typeof t === "string" && t.trim() !== "")
            : [];
        return (
          <li
            key={index}
            className={cn(
              "flex flex-col gap-1.5 rounded-md border px-4 py-3",
              good === true
                ? "border-positive/30 bg-quiz-right"
                : good === false
                  ? "border-state-struggle/30 bg-quiz-wrong"
                  : "border-border bg-bg-panel",
            )}
            data-state={good === true ? "right" : good === false ? "wrong" : undefined}
          >
            <div className="flex items-center gap-3">
              <span className="grid size-7 shrink-0 place-items-center rounded-full bg-bg-inset text-md font-semibold text-text-dim">
                {index + 1}
              </span>
              <span className="flex-1 text-base text-text">{step.label}</span>
              <input
                type="text"
                inputMode="decimal"
                value={values[index] ?? ""}
                onChange={(e) =>
                  !locked &&
                  onDraft({
                    steps: values.map((v, i) => (i === index ? e.target.value : v)),
                  })
                }
                disabled={locked}
                placeholder={step.placeholder}
                aria-label={step.label || `Step ${index + 1}`}
                className={cn(
                  // The same field as the calc value.
                  VALUE,
                  "placeholder:font-normal",
                  good === true ? "border-positive" : good === false ? "border-state-struggle" : "",
                )}
                data-testid={`quiz-v2-step-${index}`}
              />
              {good !== null && <VerdictBadge verdict={good ? "correct" : "wrong"} size={22} />}
            </div>
            {note.length > 0 && (
              <p className="pl-10 text-md text-err-ink" data-testid={`quiz-v2-step-note-${index}`}>
                Answer: {note.join(". ")}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** A draft's `steps` as the ordered list the server reads, padded to the
 *  payload's length so an untouched step is "" rather than missing. */
function asLines(value: unknown, length: number): string[] {
  const list = asArray(value);
  return Array.from({ length }, (_x, i) => (typeof list[i] === "string" ? (list[i] as string) : ""));
}

export function stepsAnswered(draft: Draft, payload: Record<string, unknown>): boolean {
  const steps = stepsOf(payload);
  if (steps.length === 0) return false;
  const values = asLines(draft?.steps, steps.length);
  // Every step: §4.23 marks each one separately and a later step can still
  // earn its mark after an earlier one goes wrong, so a blank is a mark
  // thrown away rather than a mark that was never available.
  return steps.every((_s, index) => hasText(values[index]));
}

// ── manip (§4.24) ──────────────────────────────────────────────────────────

export function ManipQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const control = asRecord(payload.control);
  const stops = asArray(control.stops).map((s) => String(s ?? ""));
  const stop = draft?.stop;
  const chosen = isIndex(stop) ? (stop as number) : -1;
  const final = isFinal(result);
  const keyStop = final && isIndex(result?.key?.stop) ? (result?.key?.stop as number) : null;
  const right = final && (result?.outcome === "correct" || (keyStop !== null && keyStop === chosen));

  return (
    <div
      className="flex flex-col gap-3 rounded-lg bg-bg-subtle px-6 py-8"
      data-testid="quiz-v2-manip"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      {/* §4.24: the simulated result is hidden until feedback. A student who
          can see the outcome before answering is reading it off, not
          working it out. The frame draws the cells here; the payload does
          not carry a drawing, so the unknown is one "?" and the outcome is
          the key's own sentence. */}
      <div className="flex min-h-33 items-center justify-center" data-testid="quiz-v2-manip-result">
        {final ? (
          <span className="max-w-160 text-center text-lg text-text">
            {String(result?.key?.outcome ?? "See the feedback below.")}
          </span>
        ) : (
          <span className="grid size-18 place-items-center rounded-full border-2 border-sap-300 bg-sap-100 text-2xl font-semibold text-text-muted">
            ?
          </span>
        )}
      </div>
      <p className="m-0 text-center text-base text-text-dim" data-testid="quiz-v2-manip-stop">
        {chosen < 0 ? "Move the slider" : stops[chosen]}
      </p>
      <input
        type="range"
        min={0}
        max={Math.max(0, stops.length - 1)}
        step={1}
        value={chosen < 0 ? 0 : chosen}
        onChange={(e) => !locked && onDraft({ stop: Number(e.target.value) })}
        disabled={locked}
        aria-label="Change the setting"
        aria-valuetext={stops[chosen < 0 ? 0 : chosen]}
        className="w-full accent-accent"
        data-testid="quiz-v2-manip-slider"
      />
      <div className="flex justify-between gap-2 text-md text-text-dim" aria-hidden="true">
        {stops.map((label, i) => (
          <span
            key={i}
            className={cn(
              "inline-flex items-center gap-1",
              i === chosen ? "font-bold text-text" : "font-medium",
            )}
            data-state={
              !final ? undefined : i === chosen ? (right ? "right" : "wrong") : i === keyStop ? "right" : undefined
            }
          >
            {label}
            {final && i === chosen && <VerdictBadge verdict={right ? "correct" : "wrong"} size={16} />}
            {final && i === keyStop && i !== chosen && <VerdictBadge verdict="correct" size={16} />}
          </span>
        ))}
      </div>
    </div>
  );
}

export function manipAnswered(draft: Draft): boolean {
  // The slider starts at stop 0 but the ANSWER is unset until it is moved:
  // `stop` is absent until `onChange` fires, so a student who never touched
  // it has not answered, however the slider looks.
  return isIndex(draft?.stop);
}

// ── predict (§4.25) ────────────────────────────────────────────────────────

/** "2 chromosomes" is drawn as the frame draws it: the number large, the unit
 *  small under it. Any other option is plain text in the same tile. */
function splitOption(option: string): { big: string; small: string } | null {
  const match = /^(-?[\d.,/]{1,8})\s+(\S.*)$/.exec(option);
  return match ? { big: match[1], small: match[2] } : null;
}

export function PredictQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const options = asArray(payload.options).map((o) => String(o ?? ""));
  const selected = isIndex(draft?.selected) ? (draft?.selected as number) : -1;
  const final = isFinal(result);
  const keyCorrect = result?.key?.correct;
  const [focus, setFocus] = React.useState(0);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (locked || options.length === 0) return;
    const step =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? 1
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? -1
          : 0;
    if (step === 0) return;
    event.preventDefault();
    const next = (focus + step + options.length) % options.length;
    setFocus(next);
    onDraft({ selected: next });
  };

  return (
    <div
      className="flex flex-col gap-3"
      data-testid="quiz-v2-predict"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      <p className="text-md text-text">What do you think happens?</p>
      <div
        role="radiogroup"
        aria-label="Your prediction"
        onKeyDown={onKeyDown}
        className={cn("grid gap-3", options.length <= 4 ? "grid-flow-col auto-cols-fr" : "grid-cols-4")}
        data-testid="quiz-v2-predict-options"
      >
        {options.map((option, index) => {
          const chosen = index === selected;
          const isKey = final && isIndex(keyCorrect) && keyCorrect === index;
          const wrongPick = final && chosen && !isKey && isIndex(keyCorrect);
          const parts = splitOption(option);
          // The house answer row's looks, on a tile: `AnswerRow` rather than
          // `ui/AnswerOption` because a prediction is a number over its
          // unit, not a lettered line of text.
          const look: AnswerState = isKey
            ? "correct"
            : wrongPick
              ? "chosen-wrong"
              : chosen
                ? "selected"
                : "default";
          return (
            <AnswerRow
              key={index}
              look={look}
              state={isKey ? "right" : wrongPick ? "wrong" : chosen ? "selected" : undefined}
              checked={chosen}
              disabled={locked}
              label={`${option}${isKey ? " — correct answer" : wrongPick ? " — your answer, incorrect" : ""}`}
              tabIndex={index === (selected >= 0 ? selected : focus) ? 0 : -1}
              onSelect={() => {
                setFocus(index);
                if (!locked) onDraft({ selected: index });
              }}
              className="relative min-h-22 flex-col justify-center gap-0.5 p-3 text-center"
              testid={`quiz-v2-predict-options-option-${index}`}
            >
              {parts ? (
                <>
                  <span className="font-serif text-5xl leading-none font-semibold text-text">{parts.big}</span>
                  <span className="text-sm text-text-muted">{parts.small}</span>
                </>
              ) : (
                <span className="text-lg text-text">{option}</span>
              )}
              {/* The row's own ✓ / ✕, in the tile's corner. */}
              <AnswerRowMark look={look} className="absolute top-2 right-2" />
            </AnswerRow>
          );
        })}
      </div>
      {/* Committing BEFORE the reveal is the whole type (§4.25). The reveal
          is drawn only once the answer is in and graded. */}
      {final && (
        <p
          className="rounded-md bg-bg-subtle px-5 py-4 text-center text-lg text-text"
          data-testid="quiz-v2-predict-reveal"
        >
          {typeof result?.key?.reveal_text === "string" && result.key.reveal_text
            ? result.key.reveal_text
            : isIndex(keyCorrect)
              ? `What happens: ${options[keyCorrect as number]}`
              : "See the feedback below."}
        </p>
      )}
    </div>
  );
}

export function predictAnswered(draft: Draft): boolean {
  return isIndex(draft?.selected);
}

// ── build (§4.26) ──────────────────────────────────────────────────────────

/** A piece's height: the app's button, a step taller so a marked piece
 *  holds its badge without growing. */
const PIECE = "min-h-10";

export function BuildQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const blocks = asArray(payload.blocks).map((b) => String(b ?? ""));
  const sequence = (asArray(draft?.sequence).filter(isIndex) as number[]) ?? [];
  const final = isFinal(result);
  const keySequence = final ? keyIndices(result?.key?.sequence) : null;
  const allRight = final && result?.outcome === "correct";

  const add = (index: number) => {
    if (locked || sequence.includes(index)) return;
    onDraft({ sequence: [...sequence, index] });
  };
  const removeAt = (position: number) => {
    if (locked) return;
    onDraft({ sequence: sequence.filter((_b, i) => i !== position) });
  };

  return (
    <div
      className="flex flex-col gap-3"
      data-testid="quiz-v2-build"
      data-locked={locked ? "true" : undefined}
      data-final={final ? "true" : undefined}
    >
      <div
        className={cn(
          "flex min-h-18 flex-wrap items-center gap-2 rounded-md border-2 p-3 transition-colors",
          final
            ? cn(allRight ? "border-positive bg-quiz-right" : "border-state-struggle bg-quiz-wrong")
            : "border-dashed border-border-strong bg-bg-subtle",
        )}
        data-state={final ? (allRight ? "right" : "wrong") : undefined}
        data-testid="quiz-v2-build-area"
      >
        {sequence.length === 0 ? (
          <span className="text-md text-text-muted">Choose the pieces in order.</span>
        ) : (
          sequence.map((blockIndex, position) => {
            const good = !final ? null : allRight ? true : keySequence ? keySequence[position] === blockIndex : null;
            return (
              <Button
                key={position}
                onClick={() => removeAt(position)}
                disabled={locked}
                aria-label={`${position + 1}: ${blocks[blockIndex]}.${good === null ? " Select to remove." : good ? " Correct." : " Incorrect."}`}
                data-state={good === true ? "right" : good === false ? "wrong" : undefined}
                className={cn(
                  PIECE,
                  q.raisedSm,
                  answerTone(good === true ? "right" : good === false ? "wrong" : "plain"),
                )}
                data-testid={`quiz-v2-build-placed-${position}`}
              >
                {blocks[blockIndex]}
                {good !== null && <VerdictBadge verdict={good ? "correct" : "wrong"} size={22} />}
              </Button>
            );
          })
        )}
      </div>
      {final && !allRight && keySequence && (
        // The right order as ghost outlines, so the student's own chips above
        // stay as they built them.
        <div className="flex flex-wrap items-center gap-2" data-testid="quiz-v2-build-ghost">
          <span className="text-md font-semibold text-err-ink">Should be</span>
          {keySequence.map((blockIndex, position) => (
            <span
              key={position}
              // The button's shape as an outline: where a piece belongs, not
              // a piece.
              className="inline-flex min-h-10 items-center rounded-sm border border-dashed border-positive px-3.5 text-md font-medium text-text-dim"
            >
              {blocks[blockIndex]}
            </span>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2.5" role="group" aria-label="Pieces">
        {blocks.map((block, index) =>
          sequence.includes(index) ? null : (
            <Button
              key={index}
              onClick={() => add(index)}
              disabled={locked}
              className={cn(PIECE, q.raisedSm, RAISE_PLAIN)}
              data-testid={`quiz-v2-block-${index}`}
            >
              {block}
            </Button>
          ),
        )}
      </div>
      {/* §4.26's blocks include decoys, so "use them all" is the wrong
          instruction and saying nothing would imply it. */}
      {!locked && (
        <p className="text-xs text-text-muted" data-testid="quiz-v2-build-note">
          Not every piece belongs.
        </p>
      )}
    </div>
  );
}

export function buildAnswered(draft: Draft): boolean {
  return (asArray(draft?.sequence).filter(isIndex) as number[]).length > 0;
}
