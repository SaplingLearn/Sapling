"use client";

/**
 * The page every Practice-from-your-files frame sits in, and the controls
 * more than one of them uses (`Quiz Launcher 7.dc.html`'s `pe-*` frames).
 *
 * These are app-shell pages, not focus-mode screens: the real SideNav stays
 * beside them, so the prototype's own sidebar is not drawn here.
 */

import React from "react";

import { Button, Chip } from "@/components/ui";
import { cn } from "@/lib/cn";

import { quizStyles as s } from "../kit";
import { STAGE_STEP, STEP_LABELS, type PracticeStage } from "./model";

/** The label above a group of choices or a list: the app's `.label-micro`. */
export const SECTION_LABEL = "label-micro";

/** The app's card (`.card`), for stats, tips, rows and asides. */
export const CARD = "card";

/**
 * What the frames' closing key ("Read these files", "Make practice") adds to
 * the app's primary `Button`: it fills its column, and it carries the raise
 * hooks the 3D style refills in its own PR. The shape, the colour and the
 * disabled inks are `.btn--primary`'s.
 */
export const PRIMARY_KEY = cn("justify-center whitespace-nowrap [--raise:var(--raise-accent)]", s.raised);

export interface PracticeFrameProps {
  stage: PracticeStage;
  /** The course chip beside the title; absent when the screen has none. */
  courseLabel?: string | null;
  /** "Quiz Builder": the way back out. Absent means no link. */
  onBack?: () => void;
  backLabel?: string;
  children: React.ReactNode;
}

export function PracticeFrame({
  stage,
  courseLabel,
  onBack,
  backLabel = "Quiz Builder",
  children,
}: PracticeFrameProps) {
  const current = STAGE_STEP[stage];
  return (
    <div className="flex flex-col" data-testid="quiz-v2-practice" data-stage={stage}>
      <header className="flex flex-wrap items-center gap-x-4.5 gap-y-3 border-b border-border pb-4">
        {onBack && (
          <Button
            variant="ghost"
            size="sm"
            onClick={onBack}
            className="-ml-2.5 whitespace-nowrap text-text-muted hover:text-text"
            data-testid="quiz-v2-practice-back-to-builder"
          >
            ‹ {backLabel}
          </Button>
        )}
        <h1 className="h-serif m-0 text-3xl whitespace-nowrap">Practice from your files</h1>
        {courseLabel && <Chip data-testid="quiz-v2-practice-course">{courseLabel}</Chip>}
        <span className="flex-1" />
        <ol
          aria-label="Steps"
          className="m-0 flex list-none items-center gap-2.5 p-0"
          data-testid="quiz-v2-practice-steps"
        >
          {STEP_LABELS.map((label, i) => {
            const reached = i <= current;
            return (
              <li
                key={label}
                aria-current={i === current ? "step" : undefined}
                data-testid={`quiz-v2-practice-step-${i + 1}`}
                data-state={i === current ? "current" : reached ? "done" : "next"}
                className={cn(
                  "inline-flex items-center gap-2 text-md whitespace-nowrap",
                  i === current ? "font-semibold" : "font-medium",
                  reached ? "text-text" : "text-text-muted",
                )}
              >
                <span
                  className={cn(
                    "grid size-5 place-items-center rounded-full text-xs font-semibold",
                    reached ? "bg-brand-forest text-text-on-fill" : "bg-bg-subtle text-text-muted",
                  )}
                >
                  {i + 1}
                </span>
                {label}
                {i < STEP_LABELS.length - 1 && (
                  <span aria-hidden="true" className="ml-1 h-px w-4 bg-border-strong" />
                )}
              </li>
            );
          })}
        </ol>
      </header>
      <div className="pt-7" data-testid="quiz-v2-practice-main">
        {children}
      </div>
    </div>
  );
}

export interface SegOption {
  key: string;
  title: string;
  sub?: string;
}

/**
 * One row of choice cards (`peSeg`): a title and an optional line under it,
 * the chosen one in the accent tint.
 *
 * Bespoke because the app's pick-one controls (`ui/SegmentedControl`,
 * `ui/Toggle`) take a one-word label and nothing under it. A choice with no
 * second line uses `SegmentedControl` instead (the file kind, `UploadStep`).
 * The card is the app's: `--r-md`, a hairline border, the accent for chosen.
 */
export function SegGroup({
  label,
  options,
  value,
  onPick,
  columns,
  testid,
}: {
  label: string;
  options: SegOption[];
  value: string;
  onPick: (key: string) => void;
  columns: number;
  testid: string;
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      data-testid={testid}
      className="grid gap-2"
      style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
    >
      {options.map((option) => {
        const on = option.key === value;
        return (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => onPick(option.key)}
            data-testid={`${testid}-${option.key}`}
            className={cn(
              "flex flex-col items-start gap-0.5 rounded-md border px-3.5 py-3 text-left text-text",
              s.raisedSm,
              on
                ? cn("border-accent bg-accent-soft [--raise:var(--sap-300)]", s.lifted)
                : "border-border bg-bg-panel hover:border-border-strong hover:bg-bg-subtle [--raise:var(--raise-neutral)]",
            )}
          >
            <span className="text-md font-semibold">{option.title}</span>
            {option.sub && <span className="text-sm leading-snug text-text-muted">{option.sub}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** The proportional bar and legend under "Question types" and the summary. */
export function TypeBar({
  slices,
  byPoints,
  testid,
  weight,
  label,
}: {
  slices: { key: string; name: string; color: string }[];
  byPoints: boolean;
  testid: string;
  weight: (key: string) => number;
  label: (key: string) => string;
}) {
  return (
    <div className="flex flex-col gap-2.5" data-testid={testid} data-by={byPoints ? "points" : "count"}>
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {slices.map((slice) => (
          <span
            key={slice.key}
            title={slice.name}
            className="min-w-0"
            // Runtime: the share of the paper this type is.
            style={{ flex: weight(slice.key), background: slice.color }}
          />
        ))}
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-sm text-text">
        {slices.map((slice) => (
          <span key={slice.key} className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              className="size-2 rounded-full"
              // Runtime: the type's own colour.
              style={{ background: slice.color }}
            />
            {slice.name} <strong>{label(slice.key)}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}
