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
 */

import React from "react";

import { cn } from "@/lib/cn";

import { quizStyles as q } from "../kit";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, hasText, isIndex } from "./contract";
import { ChoiceGroup } from "./shared";

// ── calc (§4.22) ───────────────────────────────────────────────────────────

/** §4.22: work lines are stored and shown back, never graded. */
export const MAX_WORK_LINES = 8;

export function CalcQuestion({ payload, draft, onDraft, locked }: TypeProps) {
  const units = asArray(payload.units).map((u) => String(u ?? ""));
  const allowWork = payload.allow_work === true;
  const value = typeof draft?.value === "string" ? draft.value : "";
  const unit = typeof draft?.unit === "string" ? draft.unit : "";
  const work = asArray(draft?.work).map((w) => String(w ?? ""));
  const [showWork, setShowWork] = React.useState(work.length > 0);

  const patch = (next: Record<string, unknown>) => onDraft({ ...asRecord(draft), ...next });

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-calc">
      <div className="flex flex-wrap items-center gap-2">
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
          aria-label="Your answer"
          // Q6's own measured numbers (220x48, radius 12, 18px/700, border
          // 0.18 = --border-strong): no Sapling token sits at 12, so the
          // radius is kept exact rather than rounded to the nearest one.
          // FLAT, not raised: this is a text input (§4.3).
          className="h-12 w-[220px] rounded-[12px] border-[1.5px] border-border-strong bg-bg-panel px-4 text-[18px] font-bold text-text outline-none focus-visible:border-accent"
          data-testid="quiz-v2-calc-value"
        />
        {units.length > 0 && (
          <select
            value={unit}
            onChange={(e) => !locked && patch({ unit: e.target.value })}
            disabled={locked}
            aria-label="Unit"
            // Flat and matched to the value input beside it, not raised.
            className="h-12 rounded-[12px] border-[1.5px] border-border-strong bg-bg-panel px-3.5 text-lg font-semibold text-text outline-none focus-visible:border-accent"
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
      </div>
      {allowWork && !locked && (
        <div className="flex flex-col gap-1.5">
          {showWork ? (
            <>
              <label className="text-xs text-text-muted" htmlFor="quiz-v2-calc-work">
                Your working — kept with your answer, not marked
              </label>
              <textarea
                id="quiz-v2-calc-work"
                value={work.join("\n")}
                onChange={(e) =>
                  patch({ work: e.target.value.split("\n").slice(0, MAX_WORK_LINES) })
                }
                rows={3}
                // Textareas stay FLAT (§4.3): border only, no raise.
                className="w-full rounded-[12px] border-[1.5px] border-border-strong bg-bg-panel px-4 py-3 font-code text-base text-text outline-none focus-visible:border-accent"
                data-testid="quiz-v2-calc-work"
              />
            </>
          ) : (
            <button
              type="button"
              onClick={() => setShowWork(true)}
              className="self-start text-xs text-text-muted underline"
              data-testid="quiz-v2-calc-show-work"
            >
              Show your working (optional)
            </button>
          )}
        </div>
      )}
      {locked && work.length > 0 && (
        <div className="rounded-lg border border-border bg-bg-subtle p-2" data-testid="quiz-v2-calc-work-shown">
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
  const parts = result?.parts ?? null;

  return (
    <ol className="flex flex-col gap-2" data-testid="quiz-v2-steps">
      {steps.map((step, index) => {
        const marked = parts?.[String(index)];
        return (
          <li key={index} className="flex items-center gap-2">
            <span className="w-4 text-xs text-text-muted">{index + 1}</span>
            <span className="flex-1 text-md text-text">{step.label}</span>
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
                // Flat text input (§4.3); rounded-md is the nearest token
                // to the handoff's "inputs" radius.
                "w-32 rounded-md border bg-bg-panel p-1.5 text-md text-text outline-none focus-visible:border-accent",
                marked === true ? "border-accent" : marked === false ? "border-err" : "border-border",
              )}
              data-testid={`quiz-v2-step-${index}`}
            />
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

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-manip">
      <div className="flex items-center gap-3">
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
          className="flex-1 accent-accent"
          data-testid="quiz-v2-manip-slider"
        />
        <span className="w-32 text-right text-md text-text" data-testid="quiz-v2-manip-stop">
          {chosen < 0 ? "Move the slider" : stops[chosen]}
        </span>
      </div>
      {/* §4.24: the simulated result is hidden until feedback. A student who
          can see the outcome before answering is reading it off, not
          working it out. */}
      <div
        className="rounded-lg border border-border bg-bg-subtle p-4 text-center text-md text-text-muted"
        data-testid="quiz-v2-manip-result"
      >
        {locked && result ? String(result.key?.outcome ?? "See the feedback below.") : "?"}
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

export function PredictQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const options = asArray(payload.options).map((o) => String(o ?? ""));
  const selected = draft?.selected;
  const keyCorrect = result?.key?.correct;

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-predict">
      <p className="text-md text-text">What do you think happens?</p>
      <ChoiceGroup
        options={options}
        picked={isIndex(selected) ? [selected as number] : []}
        onPick={(index) => onDraft({ selected: index })}
        locked={locked}
        answerKey={isIndex(keyCorrect) ? [keyCorrect as number] : null}
        label="Your prediction"
        testid="quiz-v2-predict-options"
      />
      {/* Committing BEFORE the reveal is the whole type (§4.25). The reveal
          is drawn only once the answer is in. */}
      {locked && (
        <p className="text-md text-text" data-testid="quiz-v2-predict-reveal">
          {isIndex(keyCorrect) ? `What happens: ${options[keyCorrect as number]}` : "See the feedback below."}
        </p>
      )}
    </div>
  );
}

export function predictAnswered(draft: Draft): boolean {
  return isIndex(draft?.selected);
}

// ── build (§4.26) ──────────────────────────────────────────────────────────

export function BuildQuestion({ payload, draft, onDraft, locked }: TypeProps) {
  const blocks = asArray(payload.blocks).map((b) => String(b ?? ""));
  const sequence = (asArray(draft?.sequence).filter(isIndex) as number[]) ?? [];

  const add = (index: number) => {
    if (locked || sequence.includes(index)) return;
    onDraft({ sequence: [...sequence, index] });
  };
  const removeAt = (position: number) => {
    if (locked) return;
    onDraft({ sequence: sequence.filter((_b, i) => i !== position) });
  };

  return (
    <div className="flex flex-col gap-3" data-testid="quiz-v2-build">
      <div className="flex min-h-16 flex-wrap items-start gap-2 rounded-quiz border-[1.5px] border-dashed border-border-strong bg-bg-subtle p-3">
        {sequence.length === 0 ? (
          <span className="text-md text-text-muted">Choose the pieces in order.</span>
        ) : (
          sequence.map((blockIndex, position) => (
            <button
              key={position}
              type="button"
              onClick={() => removeAt(position)}
              disabled={locked}
              aria-label={`${position + 1}: ${blocks[blockIndex]}. Select to remove.`}
              className={cn(
                "rounded-quiz border-[1.5px] border-accent bg-accent-soft px-3 py-1.5 text-base font-medium text-accent",
                "[--raise:var(--sap-300)]",
                q.raisedSm,
              )}
              data-testid={`quiz-v2-build-placed-${position}`}
            >
              <span className="mr-1 text-xs text-text-muted">{position + 1}</span>
              {blocks[blockIndex]}
            </button>
          ))
        )}
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Pieces">
        {blocks.map((block, index) =>
          sequence.includes(index) ? null : (
            <button
              key={index}
              type="button"
              onClick={() => add(index)}
              disabled={locked}
              className={cn(
                "rounded-quiz border-[1.5px] border-border bg-bg-panel px-3 py-1.5 text-base font-medium text-text",
                "[--raise:var(--raise-neutral)]",
                q.raisedSm,
              )}
              data-testid={`quiz-v2-block-${index}`}
            >
              {block}
            </button>
          ),
        )}
      </div>
      {/* §4.26's blocks include decoys, so "use them all" is the wrong
          instruction and saying nothing would imply it. */}
      <p className="text-xs text-text-muted" data-testid="quiz-v2-build-note">
        Not every piece belongs.
      </p>
    </div>
  );
}

export function buildAnswered(draft: Draft): boolean {
  return (asArray(draft?.sequence).filter(isIndex) as number[]).length > 0;
}
