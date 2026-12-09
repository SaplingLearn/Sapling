"use client";

/**
 * Setup's right-hand rail (`Quiz Setup.dc.html`, "Quiz settings").
 *
 * Everything on it changes the quiz that is about to be built, and the
 * handoff keeps them in one column precisely so the Start button sits under
 * the consequences of each one: pick Deep and the split bar below grows,
 * the estimate follows the mix actually chosen.
 *
 * The split bar is the rail's most useful line. "12 questions" says nothing
 * about a quiz over three concepts; "Meiosis 4, Mitosis 4, Cell cycle 4"
 * says what the next twenty minutes will actually be spent on. It is an
 * EVEN split because that is what the planner guarantees before it sees the
 * material — the real per-concept counts arrive on the preview, from the
 * items it built.
 */

import React from "react";

import { Button } from "@/components/ui/Button";
import { Switch as UiSwitch } from "@/components/ui/Switch";
import { cn } from "@/lib/cn";

import { Raised, quizStyles as q } from "../kit";
import type { QuizV2ConceptTile, QuizV2Length, QuizV2Preset } from "@/lib/quizV2/types";

import { Glyph } from "./Glyph";
import { EXAM_PRESET, LENGTH_ICONS, PRESET_ICONS } from "./icons";

/** The handoff's four-colour split, in the app's own palette. */
const SPLIT_TONES = [
  "bg-accent",
  "bg-c-sky",
  "bg-c-amber",
  "bg-c-plum",
] as const;

export interface Share {
  conceptId: string;
  name: string;
  n: number;
  tone: string;
}

/**
 * How many questions each concept gets.
 *
 * The remainder goes to the concepts the student picked FIRST, which is the
 * only ordering they can predict. Spreading it by `need` would be defensible
 * arithmetic and an unexplainable bar.
 */
export function shares(concepts: QuizV2ConceptTile[], total: number): Share[] {
  if (concepts.length === 0 || total <= 0) return [];
  const base = Math.floor(total / concepts.length);
  const extra = total - base * concepts.length;
  return concepts.map((c, i) => ({
    conceptId: c.concept_id,
    name: c.name,
    n: base + (i < extra ? 1 : 0),
    tone: SPLIT_TONES[i % SPLIT_TONES.length],
  }));
}

/**
 * One setting, with its own explanation beside the switch.
 *
 * The switch itself is the app's (`ui/Switch`): the hand-rolled one here
 * drew its OFF track in `border-strong`, which is an 18%-opacity ink on a
 * panel — on screen it read as no switch at all, just a pale dot. The
 * label and the note stay ours, because what a setting DOES is the half
 * a shared component cannot supply.
 */
function Setting({
  checked,
  onChange,
  label,
  note,
  testid,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  note?: string;
  testid: string;
}) {
  const noteId = `${testid}-note`;
  return (
    <div className="flex items-start justify-between gap-3 text-left" data-testid={`${testid}-row`}>
      <span className="flex min-w-0 flex-col gap-px">
        <span className="text-md font-medium text-text">{label}</span>
        {note && (
          // Described BY the note, not just beside it: what the setting
          // does is the half that tells a student whether to turn it on,
          <span id={noteId} className="text-sm leading-snug text-text-dim">
            {note}
          </span>
        )}
      </span>
      <span aria-describedby={note ? noteId : undefined}>
        <UiSwitch checked={checked} onChange={onChange} label={label} testid={testid} />
      </span>
    </div>
  );
}

export interface SettingsRailProps {
  lengths: QuizV2Length[];
  length: string;
  onLength: (key: string) => void;
  /** The preset the current selection IS, for the Question types button. */
  preset: QuizV2Preset | undefined;
  typeCount: number;
  typeNames: string[];
  onOpenTypes: () => void;
  prereqWarmups: boolean;
  onPrereqWarmups: (on: boolean) => void;
  minutes: number;
  concepts: QuizV2ConceptTile[];
  items: number;
  onStart: () => void;
  starting?: boolean;
  /** Why Start is refused, when it is. */
  blocked?: string | null;
}

export function SettingsRail(props: SettingsRailProps) {
  const split = shares(props.concepts, props.items);
  const examPreset = props.preset?.key === EXAM_PRESET;
  const summary = props.typeNames.slice(0, 3).join(", ") + (props.typeNames.length > 3 ? "…" : "");

  return (
    <aside
      aria-label="Quiz settings"
      className="card flex flex-col gap-5 self-start p-6"
      data-testid="quiz-v2-setup-rail"
    >
      <div className="flex flex-col gap-2.5">
        <span className="label-micro">Length</span>
        <div role="radiogroup" aria-label="Length" className="grid grid-cols-3 gap-2">
          {props.lengths.map((option) => {
            const on = option.key === props.length;
            return (
              <button
                key={option.key}
                type="button"
                role="radio"
                aria-checked={on}
                onClick={() => props.onLength(option.key)}
                className={cn(
                  // The app's option tile (`.answer-option`), stacked: its
                  // border, hover and the selected ring are the shared ones.
                  "answer-option flex-col items-center gap-0 px-1 py-2.5 text-center",
                  on && "answer-option--selected",
                  q.raisedSm,
                  on ? "[--raise:var(--sap-300)]" : "[--raise:var(--raise-neutral)]",
                )}
                data-testid={`quiz-v2-length-${option.key}`}
              >
                <Glyph
                  d={LENGTH_ICONS[option.key]}
                  size={24}
                  className={cn("mb-1", on ? "text-accent" : "text-text-dim")}
                />
                <span className="text-md font-semibold leading-tight text-text">{option.name}</span>
                <span className="text-xs leading-snug text-text-muted">{option.items} questions</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <span className="label-micro">Question types</span>
        <Button
          onClick={props.onOpenTypes}
          className={cn(
            // The app's button, laid out as a row the width of the rail.
            "w-full justify-start gap-3 rounded-md p-3.5 text-left",
            q.raisedSm,
            examPreset
              ? "border-info bg-info-soft [--raise:var(--raise-info)]"
              : "[--raise:var(--raise-neutral)]",
          )}
          data-testid="quiz-v2-open-types"
        >
          <span
            className={cn(
              "grid size-9 shrink-0 place-items-center rounded-sm",
              examPreset ? "bg-info text-bg" : "bg-sap-100 text-accent",
            )}
          >
            <Glyph d={PRESET_ICONS[props.preset?.key ?? "custom"]} filled={examPreset} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-base font-semibold">
              {props.preset?.name ?? "Custom mix"}
            </span>
            <span className="truncate text-sm text-text-muted" data-testid="quiz-v2-type-summary">
              {props.typeCount} types · {summary}
            </span>
          </span>
          <span className="text-md font-semibold text-accent">Change</span>
        </Button>
      </div>

      <Setting
        checked={props.prereqWarmups}
        onChange={props.onPrereqWarmups}
        label="Warm up with prerequisites"
        testid="quiz-v2-prereq-toggle"
      />

      {split.length > 0 && (
        <div className="flex flex-col gap-2.5 border-t border-border pt-4">
          <div className="flex h-3 gap-0.5 overflow-hidden rounded-xs">
            {split.map((share) => (
              <span
                key={share.conceptId}
                title={share.name}
                className={cn("block", share.tone)}
                // Runtime: its share of the quiz.
                style={{ flex: share.n }}
              />
            ))}
          </div>
          <div
            className="flex flex-wrap gap-x-3.5 gap-y-1 text-md text-text"
            data-testid="quiz-v2-setup-split"
          >
            {split.map((share) => (
              <span key={share.conceptId} className="inline-flex items-center gap-1.5">
                <span aria-hidden="true" className={cn("size-2 rounded-xs", share.tone)} />
                {share.name} <strong>{share.n}</strong>
              </span>
            ))}
          </div>
        </div>
      )}

      <Raised
        tone="accent"
        fill="solid"
        size="lg"
        onClick={props.onStart}
        disabled={Boolean(props.blocked) || props.starting}
        className="w-full"
        data-testid="quiz-v2-start"
      >
        {props.starting ? "Starting…" : "Start Quiz"}
      </Raised>
      {/* A disabled button with no reason reads as a broken screen. */}
      {props.blocked && (
        <span className="-mt-3 text-sm text-text-muted" data-testid="quiz-v2-start-why">
          {props.blocked}
        </span>
      )}
    </aside>
  );
}
