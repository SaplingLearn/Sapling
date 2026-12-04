"use client";

/**
 * Setting up a quiz (Phase 3 step 11; spec §16.4, §9.1).
 *
 * Concepts, length, preset, the type picker, and the two switches. The
 * screen the design handoff calls `Quiz Setup.dc.html`, and everything a
 * student chooses here is a hard constraint on what gets generated.
 *
 * **The estimate is computed, not written down.** The handoff shows "6 min"
 * / "15 min" / "25 min" beside Quick / Standard / Deep. Those are real: each
 * type carries its own `recommended_ms`, so the estimate follows the mix the
 * student actually picked. Hardcoding them would make the number drift the
 * moment a preset changed, and a time estimate nobody maintains is worse
 * than none — a student plans their evening around it.
 *
 * **Choosing a preset replaces the type set; touching a type makes it
 * custom.** §16.4: the picker is a hard constraint on the SET. A student who
 * unticks one type of a preset has not chosen that preset any more, and
 * pretending otherwise would have the planner weight types they turned off.
 */

import React from "react";

import { cn } from "@/lib/cn";
import type {
  QuizV2ConceptTile,
  QuizV2Config,
  QuizV2Length,
  QuizV2Preset,
  QuizV2TypeInfo,
} from "@/lib/quizV2/types";

import { HowToAnswer } from "./previews/HowToAnswer";

/** §16.4: the student picked the set themselves. */
export const CUSTOM = "custom";

export interface SetupChoice {
  concepts: string[];
  length: string;
  preset: string;
  types: string[];
  stopwatchOn: boolean;
  prereqWarmups: boolean;
}

/**
 * About how long this will take.
 *
 * The mean of the chosen types' own budgets times the number of questions.
 * The mean rather than the sum of a sample: the planner mixes the types, and
 * which ones land is not known until it has run.
 */
export function estimateMinutes(
  types: QuizV2TypeInfo[],
  chosen: string[],
  items: number,
): number {
  const pool = types.filter((t) => chosen.includes(t.key));
  const source = pool.length > 0 ? pool : types;
  if (source.length === 0 || items === 0) return 0;
  const meanMs = source.reduce((sum, t) => sum + (t.recommended_ms || 0), 0) / source.length;
  return Math.max(1, Math.round((meanMs * items) / 60000));
}

function ConceptTile({
  tile,
  selected,
  onToggle,
}: {
  tile: QuizV2ConceptTile;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={selected}
      className={cn(
        "flex flex-col items-start gap-1 rounded-md border p-3 text-left",
        selected
          ? "border-accent bg-accent/10 text-text"
          : "border-border bg-bg-panel text-text hover:bg-bg-subtle",
      )}
      data-testid={`quiz-v2-concept-${tile.concept_id}`}
    >
      <span className="text-md">{tile.name}</span>
      <span className="text-xs text-text-muted">
        {Math.round(tile.mastery * 100)}%
        {/* The handoff keeps the tier and adds a "Stale" badge rather than
            inventing a fifth tier — a concept you knew and have not seen is
            not a concept you never learned. */}
        {tile.stale && <span className="ml-1.5 text-text-dim">Stale</span>}
      </span>
    </button>
  );
}

export interface QuizV2SetupProps {
  config: QuizV2Config;
  concepts: QuizV2ConceptTile[];
  value: SetupChoice;
  onChange: (next: SetupChoice) => void;
  onStart: () => void;
  /** Where the student came from, so Back goes back (§9.1's `?from=`). */
  backLabel?: string;
  onBack?: () => void;
  starting?: boolean;
}

export function QuizV2Setup({
  config,
  concepts,
  value,
  onChange,
  onStart,
  backLabel,
  onBack,
  starting = false,
}: QuizV2SetupProps) {
  const [hovered, setHovered] = React.useState<string | null>(null);
  const set = (patch: Partial<SetupChoice>) => onChange({ ...value, ...patch });

  const length = config.lengths.find((l) => l.key === value.length) ?? config.lengths[0];
  const minutes = estimateMinutes(config.types, value.types, length?.items ?? 0);

  const choosePreset = (preset: QuizV2Preset) => {
    // A preset IS its type set. `custom` carries no mix, so it leaves the
    // student's own selection alone.
    set(
      preset.key === CUSTOM
        ? { preset: CUSTOM }
        : { preset: preset.key, types: [...preset.types] },
    );
  };

  const toggleType = (key: string) => {
    const next = value.types.includes(key)
      ? value.types.filter((t) => t !== key)
      : [...value.types, key];
    // §16.4: touching a type means this is no longer the preset's mix.
    set({ types: next, preset: CUSTOM });
  };

  return (
    <div className="flex flex-col gap-6" data-testid="quiz-v2-setup">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="self-start text-md text-text-muted hover:text-text"
          data-testid="quiz-v2-setup-back"
        >
          ‹ {backLabel ?? "Back"}
        </button>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-lg text-text">What are you revising?</h2>
        <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label="Concepts">
          {concepts.map((tile) => (
            <ConceptTile
              key={tile.concept_id}
              tile={tile}
              selected={value.concepts.includes(tile.concept_id)}
              onToggle={() =>
                set({
                  concepts: value.concepts.includes(tile.concept_id)
                    ? value.concepts.filter((c) => c !== tile.concept_id)
                    : [...value.concepts, tile.concept_id],
                })
              }
            />
          ))}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg text-text">How long?</h2>
        <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How long?">
          {config.lengths.map((option: QuizV2Length) => {
            const picked = option.key === value.length;
            const mins = estimateMinutes(config.types, value.types, option.items);
            return (
              <button
                key={option.key}
                type="button"
                role="radio"
                aria-checked={picked}
                onClick={() => set({ length: option.key })}
                className={cn(
                  "rounded-sm border px-3 py-2 text-left",
                  picked ? "border-accent bg-accent/10" : "border-border bg-bg-panel hover:bg-bg-subtle",
                )}
                data-testid={`quiz-v2-length-${option.key}`}
              >
                <span className="block text-md text-text">{option.name}</span>
                <span className="block text-xs text-text-muted">
                  {option.items} questions · about {mins} min
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg text-text">What kind of questions?</h2>
        <div className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="Question mix">
          {config.presets.map((preset) => {
            const picked = preset.key === value.preset;
            return (
              <button
                key={preset.key}
                type="button"
                role="radio"
                aria-checked={picked}
                onClick={() => choosePreset(preset)}
                className={cn(
                  "rounded-md border p-3 text-left",
                  picked ? "border-accent bg-accent/10" : "border-border bg-bg-panel hover:bg-bg-subtle",
                )}
                data-testid={`quiz-v2-preset-${preset.key}`}
              >
                <span className="block text-md text-text">{preset.name}</span>
                {preset.blurb && (
                  <span className="block text-xs text-text-muted">{preset.blurb}</span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="text-lg text-text">
          Question types
          <span className="ml-2 text-xs text-text-muted" data-testid="quiz-v2-type-count">
            {value.types.length} out of {config.types.length} types chosen
          </span>
        </h2>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Question types">
          {config.types.map((type) => {
            const on = value.types.includes(type.key);
            return (
              <button
                key={type.key}
                type="button"
                onClick={() => toggleType(type.key)}
                onMouseEnter={() => setHovered(type.key)}
                onMouseLeave={() => setHovered((h) => (h === type.key ? null : h))}
                onFocus={() => setHovered(type.key)}
                onBlur={() => setHovered((h) => (h === type.key ? null : h))}
                aria-pressed={on}
                className={cn(
                  "rounded-xs border px-2 py-1 text-md",
                  on
                    ? "border-accent bg-accent/15 text-text"
                    : "border-border bg-bg-panel text-text-muted hover:bg-bg-subtle",
                )}
                data-testid={`quiz-v2-type-${type.key}`}
              >
                {type.name}
              </button>
            );
          })}
        </div>
        {/* The handoff's hover preview. Focus opens it too, so it is not a
            pointer-only affordance. */}
        {hovered && (
          <HowToAnswer
            type={hovered}
            typeName={config.types.find((t) => t.key === hovered)?.name}
            playing={false}
            className="rounded-md border border-border p-3"
          />
        )}
      </section>

      <section className="flex flex-col gap-2">
        <label className="flex items-center gap-2 text-md text-text">
          <input
            type="checkbox"
            checked={value.stopwatchOn}
            onChange={(e) => set({ stopwatchOn: e.target.checked })}
            className="accent-accent"
            data-testid="quiz-v2-stopwatch-toggle"
          />
          Stopwatch
        </label>
        <label className="flex items-center gap-2 text-md text-text">
          <input
            type="checkbox"
            checked={value.prereqWarmups}
            onChange={(e) => set({ prereqWarmups: e.target.checked })}
            className="accent-accent"
            data-testid="quiz-v2-prereq-toggle"
          />
          Warm up with prerequisites
        </label>
      </section>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onStart}
          disabled={value.concepts.length === 0 || value.types.length === 0 || starting}
          className="rounded-sm bg-accent px-4 py-2 text-md text-bg disabled:opacity-50"
          data-testid="quiz-v2-start"
        >
          {starting ? "Starting…" : "Start Quiz"}
        </button>
        {/* Why Start is dark. A student who has unticked every type is one
            click from a quiz that cannot be built, and a disabled button
            with no reason reads as a broken screen. */}
        {(value.concepts.length === 0 || value.types.length === 0) && (
          <span className="text-xs text-text-muted" data-testid="quiz-v2-start-why">
            {value.concepts.length === 0
              ? "Choose at least one concept."
              : "Choose at least one question type."}
          </span>
        )}
        <span className="ml-auto text-xs text-text-muted" data-testid="quiz-v2-estimate">
          {length?.items ?? 0} questions · about {minutes} min
        </span>
      </div>
    </div>
  );
}
