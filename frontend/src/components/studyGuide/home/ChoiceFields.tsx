"use client";
import React from "react";

import { cn } from "@/lib/cn";
import type { Depth, Goal } from "@/lib/studyGuide/types";

import { FIELD_NOTE, Field } from "./Field";
import { DEPTH_OPTIONS, GOAL_OPTIONS } from "./newGuideModel";

/** What each goal does to the guide, one line under the choice. */
export const GOAL_NOTE: Record<Goal, string> = {
  practice: "More questions, less reading",
  review: "Walks back through each idea",
  exam_prep: "What the exam asks, weakest first",
};

/** What each depth writes. The reading time is the planned outline's, never a guess. */
const DEPTH_NOTE: Record<Depth, string> = {
  cram: "One page, the essentials",
  standard: "A full guide",
  deep: "Every idea worked through",
};

/** The depth's note, with the planned reading time once the outline has one. */
export const depthNote = (depth: Depth, minutes: number | null): string =>
  depth !== "cram" && minutes ? `${DEPTH_NOTE[depth]}, about ${minutes} min` : DEPTH_NOTE[depth];

/**
 * A pick-one row as one grey track: the pressed option is the raised one.
 * Each option is a toggle button (aria-pressed), the group named by its label.
 */
export function Segments<T extends string>({ options, value, onChange, testid, labelledBy }: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  testid: string;
  labelledBy: string;
}) {
  return (
    <div role="group" aria-labelledby={labelledBy} data-testid={testid} className="flex gap-0.5 rounded-sm bg-ink-50 p-0.75">
      {options.map(option => {
        const on = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            data-testid={`${testid}-${option.value}`}
            onClick={() => onChange(option.value)}
            className={cn(
              "h-7.5 min-w-0 flex-1 cursor-pointer whitespace-nowrap rounded-xs border-0 bg-transparent px-2.5 font-sans text-md text-text-dim",
              on && "bg-bg-panel font-semibold text-text shadow-sm",
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** What the guide is for the student: practice, review or exam prep. */
export function GoalField({ value, onChange }: { value: Goal; onChange: (goal: Goal) => void }) {
  const labelId = React.useId();
  return (
    <Field label="Goal" labelId={labelId}>
      <Segments options={GOAL_OPTIONS} value={value} onChange={onChange} testid="guide-new-goal" labelledBy={labelId} />
      <span className={FIELD_NOTE}>{GOAL_NOTE[value]}</span>
    </Field>
  );
}

/** How much the guide writes: a cram sheet, a standard guide or a deep review. */
export function DepthField({ value, onChange, minutes }: {
  value: Depth;
  onChange: (depth: Depth) => void;
  /** The planned outline's reading time for the choices as they stand; null while unknown. */
  minutes: number | null;
}) {
  const labelId = React.useId();
  return (
    <Field label="Depth" labelId={labelId}>
      <Segments options={DEPTH_OPTIONS} value={value} onChange={onChange} testid="guide-new-depth" labelledBy={labelId} />
      <span className={FIELD_NOTE}>{depthNote(value, minutes)}</span>
    </Field>
  );
}
