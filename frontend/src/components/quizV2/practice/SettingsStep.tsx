"use client";

/**
 * 8.5: `pe-settings`. Set up practice.
 *
 * Only what the server acts on is drawn. Of the prototype's six controls:
 *
 * - **What to make** picks which set is practised, and is drawn when the
 *   student read more than one (a single choice is no choice).
 * - **Stopwatch** reaches the session as `stopwatch_on`.
 * - **How close to the original**, **What to cover**, **How many sets** and
 *   the "Mixed" option are not in spec §6.8 or the API (a twin session is
 *   planned one slot per ticked row, at medium difficulty, from one set),
 *   so they are left out rather than drawn as controls that do nothing.
 *   They are listed in the slice-9 report as questions for the owner.
 */

import React from "react";

import { cn } from "@/lib/cn";
import type { QuizV2SourceSet, QuizV2SourceSetKind } from "@/lib/quizV2/types";

import { setTitle } from "./BlueprintStep";
import { CARD, PRIMARY_KEY, SegGroup, TypeBar } from "./PracticeFrame";
import { hasPoints, sliceLabel, sliceWeight, typeColors, typeSlices } from "./model";

const MAKE_TITLE: Record<QuizV2SourceSetKind, string> = {
  exam: "Practice exam",
  homework: "Homework set",
  study_guide: "Study guide set",
};

const SUMMARY_TITLE: Record<QuizV2SourceSetKind, string> = {
  exam: "Practice exam",
  homework: "Homework practice set",
  study_guide: "Study guide practice set",
};

/** The prototype's one line under each "What to make" choice. */
function makeSub(set: QuizV2SourceSet): string {
  const name = setTitle(set);
  if (set.kind === "exam") return `Copies ${name}: same types, topics, points and length.`;
  if (set.kind === "homework") return `A twin of every problem in ${name}.`;
  return `A twin of every question in ${name}.`;
}

export interface SettingsStepProps {
  sets: QuizV2SourceSet[];
  excluded: Record<string, string[]>;
  /** The set id being made. */
  choice: string;
  onChoice: (setId: string) => void;
  stopwatch: boolean;
  onStopwatch: (on: boolean) => void;
  typeName: (key: string) => string;
  onMake: () => void;
  busy?: boolean;
  note?: string | null;
}

export function SettingsStep({
  sets,
  excluded,
  choice,
  onChoice,
  stopwatch,
  onStopwatch,
  typeName,
  onMake,
  busy = false,
  note,
}: SettingsStepProps) {
  const makeable = sets.filter((s) =>
    s.questions.some((q) => !(excluded[s.id] ?? []).includes(q.id)),
  );
  const set = sets.find((s) => s.id === choice) ?? makeable[0] ?? sets[0];
  const out = excluded[set.id] ?? [];
  const kept = set.questions.filter((q) => !out.includes(q.id));
  const byPoints = hasPoints(set.questions, out);
  const slices = typeSlices(set.questions, out, typeName, typeColors(set.questions));
  const points = kept.reduce((sum, q) => sum + (q.points ?? 0), 0);
  const noun = set.kind === "homework" ? "problem" : "question";
  const disabled = busy || kept.length === 0;

  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)_380px] items-start gap-7"
      data-testid="quiz-v2-practice-settings"
    >
      <div className="flex flex-col gap-5.5">
        {makeable.length > 1 && (
          <div className="flex flex-col gap-2.5">
            <span className="text-base font-bold">What to make</span>
            <SegGroup
              label="What to make"
              columns={Math.min(makeable.length, 3)}
              testid="quiz-v2-practice-make-opts"
              value={set.id}
              onPick={onChoice}
              options={makeable.map((s) => ({
                key: s.id,
                title: MAKE_TITLE[s.kind],
                sub: makeSub(s),
              }))}
            />
          </div>
        )}
        <button
          type="button"
          role="switch"
          aria-checked={stopwatch}
          onClick={() => onStopwatch(!stopwatch)}
          data-testid="quiz-v2-practice-stopwatch"
          className="flex items-center justify-between gap-3 rounded-quiz-key border-[1.5px] border-border-strong bg-bg-panel px-3.5 py-3 text-left"
        >
          <span className="flex flex-col gap-px">
            <span className="text-base font-bold">Stopwatch</span>
            <span className="text-sm text-text-muted" data-testid="quiz-v2-practice-stopwatch-sub">
              {stopwatch ? "Recommended time per problem" : "Off. Your time won't be tracked."}
            </span>
          </span>
          <span
            className={cn(
              "relative h-5 w-9 shrink-0 rounded-full transition-colors duration-200",
              stopwatch ? "bg-brand-forest" : "bg-border-strong",
            )}
          >
            <span
              className={cn(
                "absolute top-0.5 size-4 rounded-full bg-white shadow-xs transition-[left] duration-150",
                stopwatch ? "left-4.5" : "left-0.5",
              )}
            />
          </span>
        </button>
      </div>

      <aside
        aria-label="Summary"
        className={cn(CARD, "flex flex-col gap-4 p-5.5")}
        data-testid="quiz-v2-practice-summary"
      >
        <h3
          className="m-0 font-serif text-2xl leading-snug font-semibold"
          data-testid="quiz-v2-practice-summary-title"
        >
          {SUMMARY_TITLE[set.kind]}
        </h3>
        <span className="text-base text-text" data-testid="quiz-v2-practice-summary-meta">
          {kept.length} {kept.length === 1 ? noun : `${noun}s`}
          {points > 0 ? ` · ${points} points` : ""}
        </span>
        <TypeBar
          testid="quiz-v2-practice-summary-types"
          slices={slices}
          byPoints={byPoints}
          weight={(key) => sliceWeight(slices.find((x) => x.key === key)!, byPoints)}
          label={(key) => sliceLabel(slices.find((x) => x.key === key)!, byPoints)}
        />
        <span className="text-md leading-snug text-text">
          Same topics and balance as your file. Each question cites the one it&apos;s a twin of.
        </span>
        {note && (
          <p role="alert" className="m-0 text-md font-semibold text-err" data-testid="quiz-v2-practice-error">
            {note}
          </p>
        )}
        <button
          type="button"
          aria-disabled={disabled}
          onClick={() => !disabled && onMake()}
          data-testid="quiz-v2-practice-start"
          className={cn(PRIMARY_KEY, "mt-1.5", disabled && "opacity-60")}
        >
          {busy ? "Building…" : "Make my practice"}
        </button>
      </aside>
    </div>
  );
}
