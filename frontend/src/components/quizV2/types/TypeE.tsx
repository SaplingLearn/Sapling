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
 * and shows the right one, in the one reveal box at the foot of the type.
 */

import React from "react";

import { Button } from "@/components/ui";
import { FIELD_CLASS } from "@/components/learn/loopShared";
import { cn } from "@/lib/cn";

import type { Draft, TypeProps } from "./contract";
import { asArray, asRecord, hasText, isIndex } from "./contract";
import {
  AnswerSelect,
  ChoiceGroup,
  EDGE_BOX,
  Instruction,
  Note,
  Ordinal,
  PartLabel,
  QuietBox,
  Reveal,
  RevealList,
  TypeRoot,
} from "./shared";
import {
  FIELD_TONE,
  MarkSlot,
  TONE,
  VerdictMark,
  answerTone,
  isFinal,
  keyIndices,
  partVerdict,
  type Verdict,
} from "./tone";
import { CharsNote, INLINE_FIELD, MAX_CHARS } from "./TypeAText";

// ── calc (§4.22) ───────────────────────────────────────────────────────────

/** §4.22: work lines are stored and shown back, never graded. */
export const MAX_WORK_LINES = 8;

/** The server's `Answer.value` is at most 128 characters. */
const MAX_VALUE_CHARS = 128;

/** A number: the app's small field, as wide as a figure needs and never
 *  wider than the card. */
const VALUE = cn(INLINE_FIELD, "w-40 max-w-full font-semibold");

/**
 * The optional working: a box under the answer, capped at the written-answer
 * limit with its counter.
 *
 * It is there from the start rather than behind a "show your working" link:
 * opening it pushed everything under it down the card mid-answer.
 */
function CalcWork({ work, onWork }: { work: string[]; onWork: (next: string[]) => void }) {
  const id = React.useId();
  const workText = work.join("\n");
  return (
    <div className="flex flex-col gap-2">
      <PartLabel htmlFor={id}>Your working (optional, not marked)</PartLabel>
      <textarea
        id={id}
        value={workText}
        onChange={(e) => onWork(e.target.value.slice(0, MAX_CHARS).split("\n").slice(0, MAX_WORK_LINES))}
        maxLength={MAX_CHARS}
        rows={3}
        // The written-answer field, in the code face so a column of working
        // lines up.
        className={cn(FIELD_CLASS, "font-code text-text")}
        data-testid="quiz-v2-calc-work"
      />
      <span className="flex min-h-5 justify-end">
        <CharsNote length={workText.length} testid="quiz-v2-calc-work-chars" />
      </span>
    </div>
  );
}

/** How a graded calc answer is marked: the number and the unit on their own
 *  (right number, wrong unit is a partly right answer, so the unit is what to
 *  look at). Nothing until the key is revealed. */
function calcVerdicts(result: TypeProps["result"]): { value: Verdict | null; unit: Verdict | null } {
  if (!isFinal(result)) return { value: null, unit: null };
  const outcome = result?.outcome;
  return {
    value: outcome === "correct" || outcome === "partial" ? "right" : "wrong",
    unit: outcome === "correct" ? "right" : "wrong",
  };
}

/** The key's own answer and working, once the student did not get it. */
function CalcReveal({ result }: { result: TypeProps["result"] }) {
  if (!isFinal(result) || result?.outcome === "correct") return null;
  const keyValue = result?.key?.value;
  if (keyValue === undefined || keyValue === null) return null;
  const keyUnit = typeof result?.key?.unit === "string" ? result.key.unit : "";
  const worked = asArray(result?.key?.worked).filter((line): line is string => hasText(line));
  return (
    <Reveal testid="quiz-v2-calc-answer">
      <span className="font-semibold">
        {String(keyValue)}
        {keyUnit ? ` ${keyUnit}` : ""}
      </span>
      {worked.length > 0 && (
        <RevealList ordered>
          {worked.map((line, i) => (
            <li key={i}>{line}</li>
          ))}
        </RevealList>
      )}
    </Reveal>
  );
}

export function CalcQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const units = asArray(payload.units).map((u) => String(u ?? ""));
  const allowWork = payload.allow_work === true;
  const value = typeof draft?.value === "string" ? draft.value : "";
  const unit = typeof draft?.unit === "string" ? draft.unit : "";
  const work = asArray(draft?.work).map((w) => String(w ?? ""));
  const final = isFinal(result);
  const verdicts = calcVerdicts(result);

  const patch = (next: Record<string, unknown>) => onDraft({ ...asRecord(draft), ...next });

  return (
    <TypeRoot testid="quiz-v2-calc" locked={locked} final={final}>
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex max-w-full items-center gap-2">
          <input
            type="text"
            // `text`, not `number`: a number input silently drops what it
            // cannot parse, so "3.0e8" or a stray comma would vanish as the
            // student typed it and they would never know why. §5.2 parses it
            // on the server, where the rules are written down.
            inputMode="decimal"
            value={value}
            onChange={(e) => !locked && patch({ value: e.target.value })}
            readOnly={locked}
            maxLength={MAX_VALUE_CHARS}
            aria-label={verdicts.value ? `Your answer, ${verdicts.value === "right" ? "correct" : "incorrect"}` : "Your answer"}
            className={cn(VALUE, verdicts.value && FIELD_TONE[verdicts.value])}
            data-state={verdicts.value ?? undefined}
            data-testid="quiz-v2-calc-value"
          />
          <MarkSlot verdict={verdicts.value} />
        </span>
        {units.length > 0 && (
          <span
            className="flex max-w-full items-center gap-2"
            data-state={verdicts.unit ?? undefined}
            data-testid="quiz-v2-calc-unit-box"
          >
            <AnswerSelect
              value={unit}
              options={units.map((u) => ({ value: u, label: u }))}
              onChange={(next) => patch({ unit: next })}
              label="Unit"
              placeholder="Unit…"
              locked={locked}
              tone={verdicts.unit ?? "plain"}
              className="w-32"
              testid="quiz-v2-calc-unit"
            />
            <MarkSlot verdict={verdicts.unit} />
          </span>
        )}
      </div>
      {allowWork && !locked && <CalcWork work={work} onWork={(next) => patch({ work: next })} />}
      {locked && work.length > 0 && (
        <QuietBox className="flex flex-col gap-1" data-testid="quiz-v2-calc-work-shown">
          <PartLabel>Your working</PartLabel>
          <pre className="m-0 font-code text-md whitespace-pre-wrap text-text">{work.join("\n")}</pre>
        </QuietBox>
      )}
      <CalcReveal result={result} />
    </TypeRoot>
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
  unit: string;
}

function stepsOf(payload: Record<string, unknown>): Step[] {
  return asArray(payload.steps).map((s) => {
    const row = asRecord(s);
    return {
      label: String(row.label ?? ""),
      placeholder: String(row.placeholder ?? ""),
      unit: typeof row.unit === "string" ? row.unit : "",
    };
  });
}

/** What the key says a step should have been: its value as the key shows it,
 *  and why. */
function stepNote(keyStep: Record<string, unknown> | undefined): string {
  return [keyStep?.show ?? keyStep?.value, keyStep?.why]
    .filter((t): t is string => typeof t === "string" && t.trim() !== "")
    .map((t) => t.trim().replace(/\.$/, ""))
    .join(". ");
}

export function StepsQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const steps = stepsOf(payload);
  // The server's shape: `steps: list[str]`, one entry per step, in order.
  // The draft used to be a record keyed "0", "1", which parsed as nothing
  // at all — every Check on a `steps` item was refused.
  const values = asLines(draft?.steps, steps.length);
  const final = isFinal(result);
  const keySteps = final ? asArray(result?.key?.steps).map(asRecord) : [];

  // The grader keys each step's mark by its label; never decided before the
  // key is revealed.
  const verdictOf = (index: number): Verdict | null => partVerdict(result, steps[index].label, String(index));
  // Every step that was not marked right says what it should have been.
  const missed = steps.flatMap((_step, index) => {
    const note = final && verdictOf(index) !== "right" ? stepNote(keySteps[index]) : "";
    return note ? [{ index, note }] : [];
  });

  return (
    <TypeRoot>
      <ol
        className="m-0 flex list-none flex-col gap-3 p-0"
        data-testid="quiz-v2-steps"
        data-locked={locked ? "true" : undefined}
        data-final={final ? "true" : undefined}
      >
        {steps.map((step, index) => {
          const verdict = verdictOf(index);
          return (
            <li
              key={index}
              // The label takes the row and the answer wraps under it when
              // the card is too narrow for both.
              className={cn(EDGE_BOX, "flex flex-wrap items-center gap-3", verdict && TONE[verdict])}
              data-state={verdict ?? undefined}
            >
              <span className="flex min-w-40 flex-1 items-center gap-3">
                <Ordinal n={index + 1} />
                <span className="min-w-0 flex-1 text-base text-text">{step.label}</span>
              </span>
              <span className="flex max-w-full items-center gap-2">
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
                  readOnly={locked}
                  placeholder={step.placeholder}
                  aria-label={step.label || `Step ${index + 1}`}
                  // The same field as the calc value.
                  className={cn(VALUE, "placeholder:font-normal", verdict && FIELD_TONE[verdict])}
                  data-testid={`quiz-v2-step-${index}`}
                />
                {step.unit && <span className="text-base text-text-muted">{step.unit}</span>}
                <MarkSlot verdict={verdict} />
              </span>
            </li>
          );
        })}
      </ol>
      {missed.length > 0 && (
        <Reveal label={missed.length === 1 ? "Correct answer" : "Correct answers"} testid="quiz-v2-steps-answer">
          <RevealList>
            {missed.map((row) => (
              <li key={row.index} data-testid={`quiz-v2-step-note-${row.index}`}>
                Step {row.index + 1}: {row.note}.
              </li>
            ))}
          </RevealList>
        </Reveal>
      )}
    </TypeRoot>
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

/** A stop's name under the slider. The first sits at the left edge and the
 *  last at the right, as the slider's own ends do. */
/** The stop names' columns: a half at each end, a whole per middle stop. */
export function stopColumns(count: number): string {
  if (count <= 1) return "1fr";
  return ["1fr", ...Array.from({ length: count - 2 }, () => "2fr"), "1fr"].join(" ");
}

function stopAlign(index: number, count: number): string {
  if (index === 0) return "text-left";
  return index === count - 1 ? "text-right" : "text-center";
}

/** The stops' names under the slider, the chosen one in ink. Decorative: the
 *  line above says the setting, and the reveal names the right one.
 *
 *  Each name stands under its stop. The slider's handle stops at i/(n-1) of
 *  its track, so equal columns put every middle name off its stop. Instead
 *  the row is cut into 2(n-1) halves: the ends get one half each, every
 *  middle stop two, so each middle column is centred on its stop. The row
 *  is inset by half the native handle (8px a side), the part of the track
 *  the handle's centre never reaches. */
function ManipStops({
  stops,
  chosen,
  verdictOf,
}: {
  stops: string[];
  chosen: number;
  verdictOf: (index: number) => Verdict | null;
}) {
  return (
    <div
      className="grid gap-x-1 px-2 text-sm text-text-muted"
      // Runtime: the column split depends on how many stops there are.
      style={{ gridTemplateColumns: stopColumns(stops.length) }}
      aria-hidden="true"
      data-testid="quiz-v2-manip-stops"
    >
      {stops.map((label, i) => {
        const verdict = verdictOf(i);
        return (
          <span
            key={i}
            className={cn(
              "min-w-0 break-words",
              stopAlign(i, stops.length),
              i === chosen && "font-semibold text-text",
            )}
            data-state={verdict ?? undefined}
          >
            {label}
          </span>
        );
      })}
    </div>
  );
}

/** What the key says of a manip answer once it is final: whether the chosen
 *  stop is the key's, the key's stop, and what that setting does. */
function manipKey(result: TypeProps["result"], chosen: number) {
  if (!isFinal(result)) return { right: false, keyStop: null, outcome: "" };
  const keyStop = isIndex(result?.key?.stop) ? (result?.key?.stop as number) : null;
  return {
    right: result?.outcome === "correct" || (keyStop !== null && keyStop === chosen),
    keyStop,
    outcome: hasText(result?.key?.outcome) ? String(result?.key?.outcome) : "",
  };
}

/** How long the handle takes to settle on its stop after a drag, in ms. */
const SETTLE_MS = 160;

/**
 * The Manipulate slider. It drags freely, so the handle follows the pointer
 * rather than jumping stop to stop, and the stop it is nearest is the
 * answer the whole way (the label above follows it). On release the handle
 * glides onto that stop. Keys move one whole stop, as a stepped slider's
 * would.
 */
function ManipSlider({
  id,
  count,
  chosen,
  locked,
  valueText,
  onStop,
}: {
  id: string;
  count: number;
  chosen: number;
  locked: boolean;
  valueText: string | undefined;
  onStop: (stop: number) => void;
}) {
  const max = Math.max(0, count - 1);
  // Where the handle is drawn: the stop, or anywhere between two while it
  // is held or settling.
  const [pos, setPos] = React.useState<number | null>(null);
  const frame = React.useRef<number | null>(null);
  React.useEffect(
    () => () => {
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    },
    [],
  );
  const shown = pos ?? Math.max(0, chosen);

  const pick = (value: number) => {
    const stop = Math.min(max, Math.max(0, Math.round(value)));
    if (stop !== chosen) onStop(stop);
    return stop;
  };
  const settle = () => {
    if (pos === null) return;
    const from = pos;
    const to = pick(from);
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || from === to) {
      setPos(null);
      return;
    }
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / SETTLE_MS);
      const eased = 1 - (1 - t) ** 3;
      if (t >= 1) {
        frame.current = null;
        setPos(null);
        return;
      }
      setPos(from + (to - from) * eased);
      frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  };

  return (
    <input
      id={id}
      type="range"
      min={0}
      max={max}
      step="any"
      value={shown}
      onChange={(e) => {
        if (locked) return;
        if (frame.current !== null) {
          cancelAnimationFrame(frame.current);
          frame.current = null;
        }
        const value = Number(e.target.value);
        setPos(value);
        pick(value);
      }}
      onPointerUp={settle}
      onPointerCancel={settle}
      onBlur={settle}
      onKeyDown={(e) => {
        if (locked) return;
        const base = Math.max(0, chosen);
        const next =
          e.key === "ArrowRight" || e.key === "ArrowUp"
            ? base + 1
            : e.key === "ArrowLeft" || e.key === "ArrowDown"
              ? base - 1
              : e.key === "Home"
                ? 0
                : e.key === "End"
                  ? max
                  : null;
        if (next === null) return;
        e.preventDefault();
        setPos(null);
        pick(next);
      }}
      disabled={locked}
      aria-valuetext={valueText}
      className="h-8 w-full cursor-grab accent-accent active:cursor-grabbing disabled:cursor-default"
      data-testid="quiz-v2-manip-slider"
    />
  );
}

export function ManipQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const control = asRecord(payload.control);
  const controlLabel = hasText(control.label) ? String(control.label) : "Setting";
  const stops = asArray(control.stops).map((s) => String(s ?? ""));
  const chosen = isIndex(draft?.stop) ? (draft?.stop as number) : -1;
  const final = isFinal(result);
  const { right, keyStop, outcome } = manipKey(result, chosen);
  const sliderId = React.useId();
  const missed = final && !right && keyStop !== null;

  const stopVerdict = (index: number): Verdict | null => {
    if (!final) return null;
    if (index === chosen) return right ? "right" : "wrong";
    return index === keyStop ? "right" : null;
  };

  return (
    <TypeRoot testid="quiz-v2-manip" locked={locked} final={final}>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
          <PartLabel htmlFor={sliderId}>{controlLabel}</PartLabel>
          {/* What the slider is set to, in words: the stop names under it
              cannot all be read on a phone. */}
          <span className="flex items-center gap-2">
            <Instruction testid="quiz-v2-manip-stop">
              {chosen < 0 ? "Move the slider to choose a setting" : stops[chosen]}
            </Instruction>
            <MarkSlot verdict={chosen < 0 ? null : stopVerdict(chosen)} />
          </span>
        </div>
        <ManipSlider
          id={sliderId}
          count={stops.length}
          chosen={chosen}
          locked={Boolean(locked)}
          valueText={stops[Math.max(0, chosen)]}
          onStop={(stop) => onDraft({ stop })}
        />
        <ManipStops stops={stops} chosen={chosen} verdictOf={stopVerdict} />
      </div>
      {/* §4.24: the simulated result is hidden until feedback. A student who
          can see the outcome before answering is reading it off, not working
          it out. The payload carries no drawing, so the outcome is the key's
          own sentence. */}
      {final && (outcome || missed) && (
        <Reveal label={missed ? "Correct setting" : "What happens"} testid="quiz-v2-manip-result">
          {missed && <span className="font-semibold">{stops[keyStop]}. </span>}
          {outcome}
        </Reveal>
      )}
    </TypeRoot>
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
  const selected = isIndex(draft?.selected) ? (draft?.selected as number) : -1;
  const final = isFinal(result);
  const keyCorrect = final && isIndex(result?.key?.correct) ? (result?.key?.correct as number) : null;
  const revealText = final && hasText(result?.key?.reveal_text) ? String(result?.key?.reveal_text) : "";

  return (
    <TypeRoot testid="quiz-v2-predict" locked={locked} final={final}>
      {/* A prediction is a choice like any other: the house answer rows, and
          the right one marked on its row. */}
      <ChoiceGroup
        options={options}
        picked={selected >= 0 ? [selected] : []}
        onPick={(index) => onDraft({ selected: index })}
        locked={locked}
        answerKey={keyCorrect === null ? null : [keyCorrect]}
        label="Your prediction"
        testid="quiz-v2-predict-options"
      />
      {/* Committing BEFORE the reveal is the whole type (§4.25). The reveal
          is drawn only once the answer is in and graded, under everything
          the student was looking at. */}
      {revealText && (
        <Reveal label="What happens" testid="quiz-v2-predict-reveal">
          {revealText}
        </Reveal>
      )}
    </TypeRoot>
  );
}

export function predictAnswered(draft: Draft): boolean {
  return isIndex(draft?.selected);
}

// ── build (§4.26) ──────────────────────────────────────────────────────────

/** A piece's height: the app's button, a step taller so a marked piece
 *  holds its mark without growing. */
const PIECE = "min-h-10 text-left";

export function BuildQuestion({ payload, draft, onDraft, locked, result }: TypeProps) {
  const blocks = asArray(payload.blocks).map((b) => String(b ?? ""));
  const sequence = asArray(draft?.sequence).filter(isIndex) as number[];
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

  const verdictAt = (position: number): Verdict | null => {
    if (!final) return null;
    if (allRight) return "right";
    return keySequence ? (keySequence[position] === sequence[position] ? "right" : "wrong") : null;
  };

  return (
    <TypeRoot testid="quiz-v2-build" locked={locked} final={final}>
      {/* §4.26's blocks include decoys, so "use them all" is the wrong
          instruction and saying nothing would imply it. */}
      <Instruction testid="quiz-v2-build-note">
        Choose the pieces in order. Not every piece belongs. Select a placed piece to take it out.
      </Instruction>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Pieces">
        {blocks.map((block, index) => {
          const used = sequence.includes(index);
          return (
            // A used piece keeps its place here with the button's own
            // unavailable look, so the answer below never jumps up.
            <Button
              key={index}
              onClick={() => add(index)}
              disabled={locked || used}
              aria-label={used ? `${block}, placed` : undefined}
              data-used={used ? "true" : "false"}
              className={PIECE}
              data-testid={`quiz-v2-block-${index}`}
            >
              {block}
            </Button>
          );
        })}
      </div>
      <div
        className={cn(
          EDGE_BOX,
          "flex min-h-18 flex-wrap items-center gap-2 transition-colors",
          final ? TONE[allRight ? "right" : "wrong"] : "border-dashed border-border-strong",
        )}
        role="group"
        aria-label="Your answer"
        data-state={final ? (allRight ? "right" : "wrong") : undefined}
        data-testid="quiz-v2-build-area"
      >
        {sequence.length === 0 ? (
          <Note>Your pieces appear here, in the order you choose them.</Note>
        ) : (
          sequence.map((blockIndex, position) => {
            const verdict = verdictAt(position);
            return (
              <Button
                key={position}
                onClick={() => removeAt(position)}
                disabled={locked}
                aria-label={`${position + 1}: ${blocks[blockIndex]}.${verdict === null ? " Select to remove." : verdict === "right" ? " Correct." : " Incorrect."}`}
                data-state={verdict ?? undefined}
                className={cn(PIECE, answerTone(verdict ?? "plain"))}
                data-testid={`quiz-v2-build-placed-${position}`}
              >
                <span className="min-w-0 flex-1">{blocks[blockIndex]}</span>
                {verdict && <VerdictMark verdict={verdict} small />}
              </Button>
            );
          })
        )}
      </div>
      {final && !allRight && keySequence && (
        <Reveal label="Correct order" testid="quiz-v2-build-ghost">
          <RevealList ordered>
            {keySequence.map((blockIndex, position) => (
              <li key={position}>{blocks[blockIndex]}</li>
            ))}
          </RevealList>
        </Reveal>
      )}
    </TypeRoot>
  );
}

export function buildAnswered(draft: Draft): boolean {
  return (asArray(draft?.sequence).filter(isIndex) as number[]).length > 0;
}
