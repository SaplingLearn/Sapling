"use client";

import React from "react";

import { CustomSelect } from "@/components/CustomSelect";
import { Toggle } from "@/components/ui/Toggle";
import { cn } from "@/lib/cn";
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

/**
 * The row a `Toggle` stands in: a row of its own, so the pill keeps its
 * width, and a container, so its labels can answer to the room the field
 * has (`FitLabel`) rather than to the window.
 */
export const TOGGLE_ROW = "@container";

/**
 * A `TOGGLE_ROW` whose options share the field's whole width equally: a
 * choice between two ways to use a panel, which reads as its two halves.
 * `Toggle` takes no class of its own, so its track and its options are
 * reached from the row.
 */
export const TOGGLE_ROW_FILL = cn(
  TOGGLE_ROW,
  "[&>div]:flex [&>div]:flex-nowrap [&>div>button]:min-w-0 [&>div>button]:flex-1",
);

/** Where a label gives way to its short form: the row's width, in
 *  Tailwind's container steps (288px, 384px). */
const SWAP = {
  "2xs": { full: "@max-2xs:hidden", short: "@2xs:hidden" },
  sm: { full: "@max-sm:hidden", short: "@sm:hidden" },
} as const;

/**
 * A `Toggle` option's label, in a row that has to stay on ONE line down to
 * a 320px phone. A `Toggle` wraps the options it cannot fit onto a second
 * line inside its own pill, which reads as a broken control.
 *
 * Two things give, and both by the field's width (the nearest
 * `TOGGLE_ROW`), not the window's:
 *
 * - `tight`: under 320px the label sits 6px into each side of its option's
 *   padding, so the options stand closer together;
 * - `short`: under `swapBelow` the label is its shorter form.
 */
export function FitLabel({
  children,
  short,
  swapBelow = "2xs",
  tight = false,
}: {
  children: string;
  short?: string;
  swapBelow?: keyof typeof SWAP;
  tight?: boolean;
}) {
  const swap = SWAP[swapBelow];
  return (
    <span className={cn("inline-block whitespace-nowrap", tight && "@max-xs:-mx-1.5")}>
      {short && short !== children ? (
        <>
          <span className={swap.full}>{children}</span>
          <span className={swap.short}>{short}</span>
        </>
      ) : (
        children
      )}
    </span>
  );
}

export interface StyleAndLengthProps {
  presets: QuizV2Preset[];
  preset: string;
  onPreset: (key: string) => void;
  /** `short` is the label where the field is too narrow for `label`
   *  ("Standard 12" becomes "12"). */
  lengths: { value: string; label: string; short?: string }[];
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
        <div className={TOGGLE_ROW}>
          <Toggle
            options={props.lengths.map((l) => ({
              value: l.value,
              label: <FitLabel short={l.short}>{l.label}</FitLabel>,
            }))}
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
