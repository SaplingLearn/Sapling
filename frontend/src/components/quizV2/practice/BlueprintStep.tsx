"use client";

/**
 * 8.4: `pe-blueprint`. What Sapling found, and the twin preview.
 *
 * **It never hands back the original.** Every row is a summary of the
 * student's own question, enough to recognise it by; what comes back is a
 * twin of each one kept. The prototype's preview also draws the twin's text
 * ("Sapling's twin"); a twin does not exist until the quiz writes it, so
 * the preview says what is kept and what changes and shows no twin.
 *
 * Unticking is the point of the screen. The ticks are sent on the way out
 * (`PracticePane`), not held only here, so a reload between this screen and
 * the next cannot put back what the student removed.
 */

import React from "react";

import { Button, CheckBox, Chip } from "@/components/ui";
import { cn } from "@/lib/cn";
import type { QuizV2Blueprint, QuizV2SourceSet } from "@/lib/quizV2/types";

import { CARD, PRIMARY_KEY, SECTION_LABEL, TypeBar } from "./PracticeFrame";
import {
  hasPoints,
  kindTitle,
  rowNumber,
  rowText,
  sliceLabel,
  sliceWeight,
  topicShares,
  typeColors,
  typeSlices,
} from "./model";

export const setTitle = (set: QuizV2SourceSet): string =>
  set.titles?.join(", ") || kindTitle(set.kind);

export interface BlueprintStepProps {
  sets: QuizV2SourceSet[];
  active: number;
  onTab: (index: number) => void;
  /** Blueprint ids the student has unticked, per set id. */
  excluded: Record<string, string[]>;
  onToggle: (setId: string, rowId: string) => void;
  typeName: (key: string) => string;
  onNext: () => void;
  /** Back to the files, with the sets dropped. */
  onBackToFiles: () => void;
}

export function BlueprintStep({
  sets,
  active,
  onTab,
  excluded,
  onToggle,
  typeName,
  onNext,
  onBackToFiles,
}: BlueprintStepProps) {
  const set = sets[Math.min(active, sets.length - 1)];
  const out = excluded[set.id] ?? [];
  const rows = set.questions;
  const colors = typeColors(rows);
  const byPoints = hasPoints(rows);
  const slices = typeSlices(rows, out, typeName, colors);
  const homework = set.kind === "homework";
  const kept = rows.filter((q) => !out.includes(q.id)).length;
  const keptAnywhere = sets.some(
    (s) => s.questions.some((q) => !(excluded[s.id] ?? []).includes(q.id)),
  );

  const [picked, setPicked] = React.useState<Record<string, string>>({});
  const selected: QuizV2Blueprint | undefined =
    rows.find((q) => q.id === picked[set.id]) ?? rows[0];

  const concepts = new Set(rows.map((q) => q.concept || q.skill).filter(Boolean)).size;
  const points = rows.reduce((sum, q) => sum + (q.points ?? 0), 0);
  const stats: { big: string; small: string }[] = [
    { big: String(rows.length), small: homework ? "problems" : "questions" },
    ...(points > 0 ? [{ big: String(points), small: "points" }] : []),
    { big: String(concepts), small: "concepts" },
    { big: String(new Set(rows.map((q) => q.type)).size), small: "question types" },
  ];

  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)_--spacing(100)] items-start gap-7"
      data-testid="quiz-v2-practice-blueprint"
    >
      <div className="flex min-w-0 flex-col gap-5">
        {/* The app has no shared tabs component; these are drawn as the Study
            hub's exam tabs are (a title, a quieter line under it, and a 2px
            line in the brand green under the chosen one). */}
        <div
          role="tablist"
          aria-label="Source file"
          className="flex flex-wrap gap-x-7 border-b border-border"
        >
          {sets.map((tab, i) => {
            const on = i === sets.indexOf(set);
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => onTab(i)}
                data-testid={`quiz-v2-practice-tab-${tab.id}`}
                className={cn(
                  "-mb-px flex flex-col items-start border-b-2 pb-2 text-left [transition:border-color_var(--dur-fast)_var(--ease)]",
                  on ? "border-brand-forest" : "border-transparent hover:border-border-strong",
                )}
              >
                <span
                  className={cn(
                    "text-base font-semibold whitespace-nowrap",
                    on ? "text-text" : "text-text-muted",
                  )}
                >
                  {setTitle(tab)}
                </span>
                <span className="text-sm whitespace-nowrap text-text-muted">{kindTitle(tab.kind)}</span>
              </button>
            );
          })}
        </div>

        <h2 className="h-serif m-0 text-2xl" data-testid="quiz-v2-practice-blueprint-title">
          {setTitle(set)}
        </h2>

        {rows.length === 0 ? (
          <p
            className="m-0 rounded-md bg-bg-subtle px-4 py-3.5 text-md text-text-muted"
            data-testid="quiz-v2-practice-none"
          >
            We could not read any questions off that. A scan of handwriting or a page of only
            diagrams is usually the reason — try a different file.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-4 gap-2.5" data-testid="quiz-v2-practice-stats">
              {stats.map((stat) => (
                <div key={stat.small} className={cn(CARD, "flex flex-col gap-0.5 p-3.5")}>
                  <span className="h-serif text-2xl">{stat.big}</span>
                  <span className="text-sm text-text-muted">{stat.small}</span>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-2">
              <span className={SECTION_LABEL}>Question types</span>
              <TypeBar
                testid="quiz-v2-practice-types"
                slices={slices}
                byPoints={byPoints}
                weight={(key) => sliceWeight(slices.find((x) => x.key === key)!, byPoints)}
                label={(key) => sliceLabel(slices.find((x) => x.key === key)!, byPoints)}
              />
            </div>

            <div className="flex flex-col gap-2">
              <span className={SECTION_LABEL}>Topics</span>
              <div className="flex flex-wrap gap-1.5" data-testid="quiz-v2-practice-topics">
                {topicShares(rows, out, byPoints).map((topic) => (
                  <Chip key={topic.name} className="whitespace-nowrap">
                    <span className="text-text">{topic.name}</span>
                    <span>{topic.share}</span>
                  </Chip>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-baseline gap-2.5">
                <span className={SECTION_LABEL}>Questions</span>
                <span className="text-sm text-text-muted" data-testid="quiz-v2-practice-used">
                  {kept} of {rows.length} used for practice
                </span>
              </div>
              <ul className="m-0 flex list-none flex-col gap-1.5 p-0" data-testid="quiz-v2-practice-rows">
                {rows.map((row) => {
                  const on = !out.includes(row.id);
                  const sel = selected?.id === row.id;
                  const n = rowNumber(set.kind, row);
                  // A row left out is said in ink on the quiet fill, never
                  // by fading it: it is still a control, and still read.
                  const quiet = on ? "text-text-muted" : "text-ink-400";
                  return (
                    <li
                      key={row.id}
                      className={cn(
                        "flex items-center gap-3 rounded-md border px-3 py-2",
                        sel
                          ? "border-accent bg-accent-soft"
                          : on
                            ? "border-border bg-bg-panel"
                            : "border-border bg-bg-subtle",
                      )}
                    >
                      <button
                        type="button"
                        role="checkbox"
                        aria-checked={on}
                        aria-label={`Use ${n} in practice`}
                        onClick={() => onToggle(set.id, row.id)}
                        data-testid={`quiz-v2-practice-row-${row.id}`}
                        className="grid shrink-0 place-items-center rounded-xs"
                      >
                        <CheckBox checked={on} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Preview ${n}`}
                        onClick={() => setPicked((was) => ({ ...was, [set.id]: row.id }))}
                        data-testid={`quiz-v2-practice-preview-${row.id}`}
                        className={cn(
                          "flex min-w-0 flex-1 items-center gap-3 text-left",
                          on ? "text-text" : "text-ink-400",
                        )}
                      >
                        <span className={cn("w-8.5 shrink-0 text-sm font-semibold", quiet)}>{n}</span>
                        <span className="min-w-0 flex-1 truncate text-md">{rowText(row, typeName)}</span>
                        <span className="inline-flex w-34 shrink-0 items-center gap-1.5 text-sm font-medium whitespace-nowrap">
                          <span
                            className="size-2 shrink-0 rounded-full"
                            // Runtime: the type's colour on this paper.
                            style={{ background: colors[row.type] }}
                          />
                          <span className="truncate">{typeName(row.type)}</span>
                        </span>
                        <span className={cn("w-30 shrink-0 truncate text-sm", quiet)}>
                          {row.concept || row.skill || ""}
                        </span>
                        <span className="w-12 shrink-0 text-right text-sm font-semibold">
                          {!homework && row.points ? `${row.points} pts` : ""}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </>
        )}
      </div>

      <aside
        aria-label="Twin problem preview"
        className={cn(CARD, "sticky top-0 flex flex-col gap-3.5 p-5")}
        data-testid="quiz-v2-practice-twin"
      >
        <div className="flex items-baseline gap-2">
          <span className={cn(SECTION_LABEL, "flex-1")}>Twin problem preview</span>
          {selected && (
            <span className="text-sm text-text-muted" data-testid="quiz-v2-practice-cite">
              {setTitle(set)} · {homework ? `problem ${selected.position + 1}` : `Q${selected.position + 1}`}
            </span>
          )}
        </div>
        {selected && (
          <>
            <div className="flex flex-col gap-1.5">
              <span className="text-sm font-medium text-text-muted">From your file</span>
              <div
                className="body-serif rounded-md border border-border bg-bg-subtle px-3.5 py-3 text-base leading-normal"
                data-testid="quiz-v2-practice-original"
              >
                {rowText(selected, typeName)}
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5" data-testid="quiz-v2-practice-kept">
              <span className="w-full text-sm font-medium text-text-muted">Kept the same</span>
              {[
                typeName(selected.type),
                selected.concept || selected.skill || "",
                !homework && selected.points ? `${selected.points} points` : "",
              ]
                .filter(Boolean)
                .map((chip) => (
                  <Chip key={chip} className="whitespace-nowrap">
                    {chip}
                  </Chip>
                ))}
            </div>
            <span className="text-md leading-snug text-text">
              <strong className="font-semibold">Changed:</strong> new numbers or a new example, so the
              answer is different but the method is the same.
            </span>
          </>
        )}
        <Button
          variant="primary"
          size="lg"
          aria-disabled={!keptAnywhere}
          onClick={() => keptAnywhere && onNext()}
          data-testid="quiz-v2-practice-make"
          className={cn(PRIMARY_KEY, "mt-1")}
        >
          Make practice
        </Button>
        <Button
          variant="link"
          onClick={onBackToFiles}
          data-testid="quiz-v2-practice-back"
          className="self-center"
        >
          Pick other files
        </Button>
      </aside>
    </div>
  );
}
