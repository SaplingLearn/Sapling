"use client";

/**
 * Setting up a quiz (Phase 3 step 11; spec §16.4, §9.1).
 *
 * The screen the handoff calls `Quiz Setup.dc.html`: the concepts on the
 * left, everything that changes the quiz in a rail on the right, and the
 * twenty-six types behind one button rather than spread across the page.
 *
 * **Setup is about a chosen set, not a catalogue.** A student arrives here
 * having already picked — from the hub's Up next card, a concept on the map,
 * the Builder's tray — so the main column shows what they picked and offers
 * a few related ones, and "Browse all concepts" is the way back to the full
 * list. A second full picker here would be the Builder again, one screen
 * later.
 *
 * **The estimate is computed, not written down.** Each type carries its own
 * `recommended_ms`, so the minutes follow the mix actually chosen.
 * Hardcoding "15 min" would drift the moment a preset changed, and a time
 * estimate nobody maintains is worse than none — a student plans their
 * evening around it.
 *
 * **Choosing a preset replaces the type set; touching a type makes it
 * custom.** §16.4: the picker is a hard constraint on the SET, so a student
 * who unticks one type of a preset has not chosen that preset any more.
 *
 * One control from the handoff is deliberately absent: Difficulty. The
 * quiz's difficulty is chosen per item from the student's own mastery
 * (§6.3), and a control that let them lower it would change what the quiz
 * MEASURES, not just how it feels — an easy quiz passed is not evidence of
 * knowing the hard thing.
 */

import React from "react";

import type {
  QuizV2ConceptTile,
  QuizV2Config,
  QuizV2Preset,
  QuizV2TypeInfo,
} from "@/lib/quizV2/types";

import { QuizArt } from "./kit";
import { ConceptCard, SuggestionCard, reasonFor } from "./setup/ConceptCard";
import type { ExamPlan } from "./setup/ExamPlan";
import { SettingsRail } from "./setup/SettingsRail";
import { TypePicker, offeredPresets, presetFor } from "./setup/TypePicker";

export type { ExamPlan } from "./setup/ExamPlan";

/** §16.4: the student picked the set themselves. */
export const CUSTOM = "custom";

/** How many related concepts to offer. Three is the handoff's row, and the
 *  point at which a suggestion stops being a suggestion. */
export const MAX_SUGGESTIONS = 3;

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

/**
 * What to call this quiz.
 *
 * One name, two names joined, then a count — the handoff's rule, and the
 * only one that keeps a 38px heading on one line.
 */
export function setupTitle(chosen: QuizV2ConceptTile[]): string {
  const names = chosen.map((c) => c.name).filter(Boolean);
  if (names.length === 0) return "New quiz";
  if (names.length === 1) return `${names[0]} quiz`;
  if (names.length === 2) return names.join(" + ");
  return `${names[0]} + ${names.length - 1} more`;
}

/**
 * The concepts worth offering next.
 *
 * Ordered by the planner's own `need`, because that is the app's existing
 * answer to "what should this student do next" and a second ranking here
 * would quietly disagree with the hub's.
 */
export function suggestionsFor(
  tiles: QuizV2ConceptTile[],
  chosen: string[],
): QuizV2ConceptTile[] {
  return tiles
    .filter((t) => !chosen.includes(t.concept_id))
    .slice()
    .sort((a, b) => (b.need ?? 0) - (a.need ?? 0))
    .slice(0, MAX_SUGGESTIONS);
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
  /** "Browse all concepts" → the Builder. Omitted when it is not reachable. */
  onBrowse?: () => void;
  starting?: boolean;
  /**
   * Is an exam on the calendar? It decides which preset takes the picker's
   * first slot: "Best for next exam" with one, "Exam-style" without
   * (`s-noexam`). The setup endpoint does not say yet, so it defaults to
   * true, which is what the catalog's own default preset assumes.
   */
  hasExam?: boolean;
  /** What reading the next exam produced; "Why these types for ..." is drawn
   *  only from it. Nothing is invented when it is absent. */
  examPlan?: ExamPlan | null;
  /** The status line while the exam is being read ("Reading Lectures 6 and 7…"). */
  examPlanLoading?: string | null;
}

export function QuizV2Setup({
  config,
  concepts,
  value,
  onChange,
  onStart,
  backLabel,
  onBack,
  onBrowse,
  starting = false,
  hasExam = true,
  examPlan = null,
  examPlanLoading = null,
}: QuizV2SetupProps) {
  const [picking, setPicking] = React.useState(false);
  const set = (patch: Partial<SetupChoice>) => onChange({ ...value, ...patch });

  const byId = new Map(concepts.map((c) => [c.concept_id, c]));
  // The student's own order, not the tile list's: they picked them in an
  // order, and the split bar below reads in that same order.
  const chosen = value.concepts.map((id) => byId.get(id)).filter(Boolean) as QuizV2ConceptTile[];
  const length = config.lengths.find((l) => l.key === value.length) ?? config.lengths[0];
  const minutes = estimateMinutes(config.types, value.types, length?.items ?? 0);
  const typeNames = config.types.filter((t) => value.types.includes(t.key)).map((t) => t.name);
  const offered = offeredPresets(config.presets, hasExam);
  const presetKey = presetFor(offered, value.types);
  const preset: QuizV2Preset | undefined = offered.find((p) => p.key === presetKey);

  const blocked =
    chosen.length === 0
      ? "Choose at least one concept."
      : value.types.length === 0
        ? "Choose at least one question type."
        : null;

  return (
    <div className="flex flex-col" data-testid="quiz-v2-setup">
      <header className="flex items-center gap-4 border-b border-border pb-4">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-9 items-center gap-1 rounded-xs px-2 text-md text-text-muted hover:bg-bg-subtle hover:text-text"
            data-testid="quiz-v2-setup-back"
          >
            <QuizArt name="chevron-left" size={16} />
            {backLabel ?? "Back"}
          </button>
        )}
        <span className="flex-1" />
        {onBrowse && (
          <button
            type="button"
            onClick={onBrowse}
            className="text-md font-semibold text-accent hover:underline"
            data-testid="quiz-v2-setup-browse"
          >
            Browse all concepts
          </button>
        )}
      </header>

      <div className="grid gap-8 pt-7 lg:grid-cols-[minmax(0,1fr)_392px]">
        <div className="flex min-w-0 flex-col gap-7">
          <h1 className="font-serif text-3xl text-text" data-testid="quiz-v2-setup-title">
            {setupTitle(chosen)}
          </h1>

          {chosen.length > 0 ? (
            // `auto-fill` on a real minimum, not `sm:`/`xl:` column counts.
            // The breakpoints measure the VIEWPORT, and this column is
            // whatever is left beside a 392px rail — so on a wide screen
            // they asked for three columns in 380px and every concept
            // name wrapped to three lines or truncated to nothing.
            <div
              className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(224px,1fr))]"
              aria-label="Concepts"
            >
              {chosen.map((tile) => (
                <ConceptCard
                  key={tile.concept_id}
                  tile={tile}
                  onRemove={
                    chosen.length > 1
                      ? () =>
                          set({ concepts: value.concepts.filter((c) => c !== tile.concept_id) })
                      : undefined
                  }
                />
              ))}
            </div>
          ) : (
            <p className="text-base text-text-muted" data-testid="quiz-v2-setup-empty">
              Nothing picked yet. Choose a concept below, or browse all of them.
            </p>
          )}

          {suggestionsFor(concepts, value.concepts).length > 0 && (
            <section className="flex flex-col gap-3">
              <h2 className="font-serif text-xl text-text">
                {chosen.length > 0 ? "Add to this quiz" : "What are you revising?"}
              </h2>
              <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(224px,1fr))]">
                {suggestionsFor(concepts, value.concepts).map((tile) => (
                  <SuggestionCard
                    key={tile.concept_id}
                    tile={tile}
                    reason={reasonFor(tile)}
                    onAdd={() => set({ concepts: [...value.concepts, tile.concept_id] })}
                  />
                ))}
              </div>
            </section>
          )}
        </div>

        <SettingsRail
          lengths={config.lengths}
          length={value.length}
          onLength={(key) => set({ length: key })}
          preset={preset}
          typeCount={value.types.length}
          typeNames={typeNames}
          onOpenTypes={() => setPicking(true)}
          stopwatchOn={value.stopwatchOn}
          onStopwatch={(on) => set({ stopwatchOn: on })}
          prereqWarmups={value.prereqWarmups}
          onPrereqWarmups={(on) => set({ prereqWarmups: on })}
          minutes={minutes}
          concepts={chosen}
          items={length?.items ?? 0}
          onStart={onStart}
          starting={starting}
          blocked={blocked}
        />
      </div>

      {picking && (
        <TypePicker
          config={config}
          value={value.types}
          preset={presetKey}
          hasExam={hasExam}
          examPlan={examPlan}
          examPlanLoading={examPlanLoading}
          onApply={(next) => {
            set({ types: next.types, preset: next.preset });
            setPicking(false);
          }}
          onClose={() => setPicking(false)}
        />
      )}
    </div>
  );
}
