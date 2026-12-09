"use client";

import React from "react";

import { CustomSelect } from "@/components/CustomSelect";
import { Toggle } from "@/components/ui/Toggle";
import type { QuizV2Preset } from "@/lib/quizV2/types";

/**
 * One labelled row of the quiz home's forms, as the New study guide dialog
 * draws one: the label, an optional muted hint beside it (a long one wraps
 * under it), and the control. `labelId` names a control that has no name of
 * its own.
 */
export function Field({
  label,
  labelId,
  hint,
  action,
  children,
}: {
  label: string;
  labelId?: string;
  hint?: React.ReactNode;
  /** A small control at the end of the label's row ("Clear"). */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-4.5 flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="label-micro" id={labelId}>
          {label}
        </span>
        {hint && <span className="text-sm text-text-muted">{hint}</span>}
        {action && <span className="ml-auto">{action}</span>}
      </div>
      {children}
    </div>
  );
}

export interface StyleAndLengthProps {
  presets: QuizV2Preset[];
  preset: string;
  onPreset: (key: string) => void;
  lengths: { value: string; label: string }[];
  length: string;
  onLength: (key: string) => void;
  /** The select's testid; each option is `<styleTestId>-option-<key>`. */
  styleTestId: string;
  /** The toggle's testid; each option is `<lengthTestId>-<key>`. */
  lengthTestId: string;
}

/**
 * A quiz's style (its question mix) and its length, side by side: the same
 * two fields, under the same two names, on the Start card and in the
 * Advanced panel.
 */
export function StyleAndLength(props: StyleAndLengthProps) {
  const lengthId = React.useId();
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label="Style">
        <CustomSelect
          value={props.preset}
          options={props.presets.map((p) => ({
            value: p.key,
            label: p.name,
            description: p.blurb || undefined,
          }))}
          onChange={props.onPreset}
          ariaLabel="Style"
          className="w-full"
          testId={props.styleTestId}
        />
      </Field>
      <Field label="Length" labelId={lengthId}>
        {/* A row of its own, so the pill keeps its width. */}
        <div>
          <Toggle
            options={props.lengths}
            value={props.length}
            onChange={props.onLength}
            testid={props.lengthTestId}
            labelledBy={lengthId}
          />
        </div>
      </Field>
    </div>
  );
}
