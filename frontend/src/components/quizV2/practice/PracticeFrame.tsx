"use client";

/**
 * The page every Practice-from-your-files frame sits in, and the controls
 * more than one of them uses (`Quiz Launcher 7.dc.html`'s `pe-*` frames).
 *
 * These are app-shell pages, not focus-mode screens: the real SideNav stays
 * beside them, so the prototype's own sidebar is not drawn here.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { quizStyles as s } from "../kit";
import { STAGE_STEP, STEP_LABELS, type PracticeStage } from "./model";

/** The label above a group of choices or a list (`10px / 0.14em / uppercase`). */
export const SECTION_LABEL =
  "text-2xs font-medium tracking-[0.14em] text-text-muted uppercase";

/** The white card the prototype uses for stats, tips and asides. */
export const CARD = "rounded-lg border border-border bg-bg-panel shadow-xs";

/** The dark green key the frames end on ("Read these files", "Make practice"). */
export const PRIMARY_KEY = cn(
  "inline-flex h-13 items-center justify-center gap-2.5 rounded-quiz-key border-2 border-brand-forest bg-brand-forest px-7 text-lg font-bold whitespace-nowrap text-white",
  "[--raise:var(--raise-accent)]",
  s.raised,
  "aria-disabled:border-bg-subtle aria-disabled:bg-bg-subtle aria-disabled:text-ink-400",
);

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
          <button
            type="button"
            onClick={onBack}
            className="-ml-1 inline-flex h-9 items-center gap-1 rounded-sm pr-2.5 pl-1.5 text-md font-medium whitespace-nowrap text-text-muted hover:bg-bg-subtle hover:text-text"
            data-testid="quiz-v2-practice-back-to-builder"
          >
            ‹ {backLabel}
          </button>
        )}
        <h1 className="m-0 font-serif text-3xl leading-tight font-medium tracking-[-0.015em] whitespace-nowrap">
          Practice from your files
        </h1>
        {courseLabel && (
          <span
            className="inline-flex h-9 items-center gap-2 rounded-md border border-border-strong bg-bg-panel px-3 text-md"
            data-testid="quiz-v2-practice-course"
          >
            <strong>{courseLabel}</strong>
          </span>
        )}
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
                  "inline-flex items-center gap-1.75 text-md whitespace-nowrap",
                  i === current ? "font-bold" : "font-medium",
                  reached ? "text-text" : "text-text-muted",
                )}
              >
                <span
                  className={cn(
                    "grid size-5.5 place-items-center rounded-full text-sm font-bold",
                    reached ? "bg-brand-forest text-white" : "bg-bg-subtle text-text-muted",
                  )}
                >
                  {i + 1}
                </span>
                {label}
                {i < STEP_LABELS.length - 1 && (
                  <span aria-hidden="true" className="ml-0.75 h-[1.5px] w-4.5 bg-border-strong" />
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
 * One row of raised choices (`peSeg`): a title and an optional line under
 * it, the chosen one in the soft green.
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
              "flex flex-col items-start gap-0.5 rounded-quiz-key border-[1.5px] px-3.5 py-3 text-left",
              s.raisedSm,
              on
                ? cn("border-brand-forest bg-accent-soft text-sap-800 [--raise:var(--sap-300)]", s.lifted)
                : "border-border bg-bg-panel text-text [--raise:var(--raise-neutral)]",
            )}
          >
            <span className="text-base font-bold">{option.title}</span>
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
      <div className="flex h-3.5 gap-0.5 overflow-hidden rounded-xs" aria-hidden="true">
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
              className="size-2.25 rounded-[2px]"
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
