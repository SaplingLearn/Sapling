"use client";

/**
 * The question-types menu (`Quiz Setup.dc.html` frames `s-types` and
 * `s-noexam`).
 *
 * Twenty-six types is too many for a row of chips, and the handoff's answer
 * is the right one: a modal where the presets do the choosing for almost
 * everyone, the groups make the long tail scannable, and the count in the
 * footer tells a student what they have actually got. It is the app's
 * `Dialog` (focus trap, Escape, scrim, scroll lock), at the prototype's
 * 940px.
 *
 * **A preset is a starting point, not a mode.** Picking one fills the
 * selection; touching any single type after that turns the choice into
 * "Custom mix" rather than silently leaving a preset name over a set that no
 * longer matches it. That is the whole reason the draft is separate from the
 * applied value: Cancel has to be able to put back exactly what was there.
 *
 * **The first preset is the exam slot.** With an exam on the calendar it is
 * "Best for next exam"; with none it is "Exam-style", and the other is not
 * offered at all (the prototype draws exactly one of them).
 *
 * **Every type has a preview.** Resting on a type, or tabbing to it, opens
 * its animation after a beat (450ms, as drawn) so passing the pointer over
 * the grid does not strobe it.
 */

import React from "react";

import Dialog from "@/components/Dialog";
import { cn } from "@/lib/cn";
import type { QuizV2Config, QuizV2Preset, QuizV2TypeInfo } from "@/lib/quizV2/types";

import { Raised, quizStyles as q } from "../kit";
import { ExamLoading, ExamWhy, type ExamPlan } from "./ExamPlan";
import { Glyph } from "./Glyph";
import { EXAM_PRESET, PRESET_ICONS, TYPE_ICONS } from "./icons";
import { TypePreview } from "./TypePreview";

/** The generic mix that takes the exam slot when there is no exam. */
export const GENERIC_EXAM_PRESET = "exam_style";

/** How long a type must be rested on before its preview opens. */
export const PREVIEW_DELAY_MS = 450;

/**
 * The presets a student can pick, in the order drawn.
 *
 * "Custom mix" is what the picker BECOMES when you deviate, so it is a label
 * and never a tile. Of the two exam presets only the one that fits the
 * calendar is offered, and a set equal to the other is then just a custom mix.
 */
export function offeredPresets(presets: QuizV2Preset[], hasExam: boolean): QuizV2Preset[] {
  const hidden = hasExam ? GENERIC_EXAM_PRESET : EXAM_PRESET;
  return presets.filter((p) => p.key !== "custom" && p.key !== hidden);
}

/** The types the catalog puts in each group, in the catalog's own order. */
export function groupedTypes(config: QuizV2Config): { name: string; types: QuizV2TypeInfo[] }[] {
  const groups: { name: string; types: QuizV2TypeInfo[] }[] = [];
  for (const type of config.types) {
    const found = groups.find((g) => g.name === type.group);
    if (found) found.types.push(type);
    else groups.push({ name: type.group, types: [type] });
  }
  return groups;
}

/**
 * Which preset a selection IS.
 *
 * Compared as a set, not a list: a student who unticked a type and ticked it
 * back has the preset they started with, and telling them otherwise would
 * make the label lie about something they can see.
 */
export function presetFor(presets: QuizV2Preset[], chosen: string[]): string {
  const wanted = [...chosen].sort().join(",");
  const match = presets.find((p) => p.types.length > 0 && [...p.types].sort().join(",") === wanted);
  return match?.key ?? "custom";
}

function PresetTile({
  preset,
  on,
  focusable,
  onPick,
}: {
  preset: QuizV2Preset;
  on: boolean;
  /** Roving tab stop: one tile of the group is in the tab order. */
  focusable: boolean;
  onPick: () => void;
}) {
  const exam = preset.key === EXAM_PRESET;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      tabIndex={focusable ? 0 : -1}
      onClick={onPick}
      className={cn(
        "flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-md border-[1.5px] px-2.5 py-3 text-center",
        q.raisedSm,
        exam
          ? on
            ? "border-info bg-info text-bg [--raise:var(--raise-info)]"
            : "border-info bg-info-soft text-text [--raise:var(--info-soft)]"
          : on
            ? "border-brand-forest bg-sap-100 text-text [--raise:var(--sap-300)]"
            : "border-border bg-bg-panel text-text [--raise:var(--raise-neutral)] hover:bg-bg-subtle",
        on && "-translate-y-0.5",
      )}
      data-testid={`quiz-v2-preset-${preset.key}`}
    >
      <span className="flex items-center justify-center gap-1.5 self-stretch">
        <Glyph d={PRESET_ICONS[preset.key]} filled={exam} className="shrink-0" />
        <span className="min-w-0 text-base font-bold leading-tight text-balance">{preset.name}</span>
      </span>
      {preset.blurb && (
        <span
          className={cn("max-w-full truncate text-sm", on && exam ? "text-bg" : "text-text-muted")}
        >
          {preset.blurb}
        </span>
      )}
    </button>
  );
}

function TypeTile({
  type,
  on,
  examPick,
  describedBy,
  onToggle,
  onRest,
}: {
  type: QuizV2TypeInfo;
  on: boolean;
  examPick: boolean;
  describedBy?: string;
  onToggle: () => void;
  /** The tile has been hovered or focused (an element), or left (null). */
  onRest: (el: HTMLElement | null) => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      aria-describedby={describedBy}
      onClick={onToggle}
      onMouseEnter={(e) => onRest(e.currentTarget)}
      onMouseLeave={() => onRest(null)}
      onFocus={(e) => onRest(e.currentTarget)}
      onBlur={() => onRest(null)}
      className={cn(
        "relative flex min-h-13 items-center gap-2.5 rounded-md border-[1.5px] px-3 py-2 text-left",
        q.raisedSm,
        on
          ? "border-brand-forest-bright bg-sap-100 [--raise:var(--sap-300)]"
          : "border-border bg-bg-panel [--raise:var(--raise-neutral)] hover:bg-bg-subtle",
      )}
      data-testid={`quiz-v2-type-${type.key}`}
    >
      <span
        className={cn(
          "grid size-7.5 shrink-0 place-items-center rounded-sm",
          on ? "bg-sap-100 text-brand-forest" : "bg-bg-subtle text-text-muted",
        )}
      >
        <Glyph d={TYPE_ICONS[type.key]} size={16} />
      </span>
      <span className="min-w-0 flex-1 text-md font-semibold leading-tight">{type.name}</span>
      {/* The tick is rendered only when it is true. A transparent one still
          reaches a screen reader's text, and "Multiple choice ✓" read out
          for a type that is OFF is the opposite of the fact. */}
      <span
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-xs border-[1.5px] text-2xs",
          on ? "border-brand-forest bg-brand-forest text-white" : "border-border-strong bg-bg-panel",
        )}
        aria-hidden="true"
      >
        {on ? "✓" : ""}
      </span>
      {examPick && (
        <span
          className="absolute -top-2 right-2 inline-flex h-4.5 items-center rounded-full bg-info px-1.5 text-2xs font-bold text-bg"
          data-testid={`quiz-v2-type-exampick-${type.key}`}
        >
          Exam pick
        </span>
      )}
    </button>
  );
}

export interface TypePickerProps {
  config: QuizV2Config;
  /** The applied selection. The draft starts from it and Cancel restores it. */
  value: string[];
  preset: string;
  /** Is an exam on the calendar? Picks which preset takes the first slot. */
  hasExam?: boolean;
  /** What reading the exam produced, for "Why these types for ...". */
  examPlan?: ExamPlan | null;
  /** While the exam is being read: the status line to show. */
  examPlanLoading?: string | null;
  onApply: (next: { types: string[]; preset: string }) => void;
  onClose: () => void;
}

export function TypePicker({
  config,
  value,
  preset,
  hasExam = true,
  examPlan = null,
  examPlanLoading = null,
  onApply,
  onClose,
}: TypePickerProps) {
  const [draft, setDraft] = React.useState<string[]>(value);
  const [draftPreset, setDraftPreset] = React.useState<string>(preset);
  const [resting, setResting] = React.useState<{ key: string; rect: DOMRect } | null>(null);
  const timer = React.useRef<number | undefined>(undefined);
  const group = React.useRef<HTMLDivElement>(null);
  const titleId = React.useId();
  const previewId = React.useId();

  React.useEffect(() => () => window.clearTimeout(timer.current), []);

  const presets = offeredPresets(config.presets, hasExam);
  const examTypes = config.presets.find((p) => p.key === EXAM_PRESET)?.types ?? [];
  const onExam = draftPreset === EXAM_PRESET;
  const loading = onExam && examPlanLoading;

  const pickPreset = (next: QuizV2Preset) => {
    setDraft([...next.types]);
    setDraftPreset(next.key);
  };

  const toggle = (key: string) => {
    const next = draft.includes(key) ? draft.filter((k) => k !== key) : [...draft, key];
    setDraft(next);
    // A hand-picked set is a custom mix, unless it happens to BE a preset,
    // in which case saying so is more use than inventing a difference.
    setDraftPreset(presetFor(offeredPresets(config.presets, hasExam), next));
  };

  const rest = (key: string) => (el: HTMLElement | null) => {
    window.clearTimeout(timer.current);
    if (!el) {
      setResting(null);
      return;
    }
    timer.current = window.setTimeout(
      () => setResting({ key, rect: el.getBoundingClientRect() }),
      PREVIEW_DELAY_MS,
    );
  };

  /** Arrow keys walk the presets and choose as they go, as a radio group
   *  does: one tab stop for the group, the arrows for the rest. */
  const onGroupKey = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const index = presets.findIndex((p) => p.key === draftPreset);
    const next = presets[(Math.max(index, 0) + step + presets.length) % presets.length];
    pickPreset(next);
    group.current?.querySelectorAll<HTMLElement>('[role="radio"]')[presets.indexOf(next)]?.focus();
  };

  const restingType = resting ? config.types.find((t) => t.key === resting.key) : undefined;
  const stop = presets.some((p) => p.key === draftPreset) ? draftPreset : presets[0]?.key;

  return (
    <Dialog
      open
      onClose={onClose}
      labelledBy={titleId}
      width="min(940px, calc(100vw - 32px))"
      padding="0"
      showCloseButton={false}
      zIndex={120}
    >
      <div
        className="flex max-h-[calc(100vh-48px)] flex-col overflow-hidden rounded-lg bg-bg"
        data-testid="quiz-v2-type-picker"
      >
        <div className="flex items-start gap-4 px-7 pb-4 pt-6">
          <h2
            id={titleId}
            className="flex-1 font-serif text-2xl font-semibold tracking-tight text-text"
          >
            Question types
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-9 place-items-center rounded-sm text-text-dim hover:bg-bg-subtle"
            data-testid="quiz-v2-type-picker-close"
          >
            ×
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto px-7 pb-5 pt-1.5">
          <div
            ref={group}
            role="radiogroup"
            aria-label="Preset"
            onKeyDown={onGroupKey}
            className="grid gap-2.5"
            style={{ gridTemplateColumns: `repeat(${presets.length}, minmax(0, 1fr))` }}
          >
            {presets.map((p) => (
              <PresetTile
                key={p.key}
                preset={p}
                on={draftPreset === p.key}
                focusable={p.key === stop}
                onPick={() => pickPreset(p)}
              />
            ))}
          </div>

          {loading && <ExamLoading status={examPlanLoading} />}
          {onExam && !loading && examPlan && <ExamWhy plan={examPlan} />}

          {groupedTypes(config).map((g) => (
            <div key={g.name} className="flex flex-col gap-2">
              <span className="text-2xs uppercase tracking-[0.14em] text-text-muted">{g.name}</span>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {g.types.map((type) => (
                  <TypeTile
                    key={type.key}
                    type={type}
                    on={draft.includes(type.key)}
                    examPick={onExam && !loading && examTypes.includes(type.key)}
                    describedBy={resting?.key === type.key ? previewId : undefined}
                    onToggle={() => toggle(type.key)}
                    onRest={rest(type.key)}
                  />
                ))}
              </div>
            </div>
          ))}
        </div>

        <div className="flex items-center gap-3 border-t border-border bg-bg-panel px-7 py-4">
          <span className="flex-1 text-md text-text" data-testid="quiz-v2-type-count">
            <strong>{draft.length}</strong> out of {config.types.length} types chosen
          </span>
          <Raised
            size="lg"
            className="h-12 rounded-md px-5.5 text-base"
            onClick={onClose}
            data-testid="quiz-v2-type-picker-cancel"
          >
            Cancel
          </Raised>
          <Raised
            tone="accent"
            fill="solid"
            size="lg"
            className="h-12 rounded-md px-7 text-base"
            disabled={draft.length === 0}
            onClick={() => onApply({ types: draft, preset: draftPreset })}
            data-testid="quiz-v2-type-picker-apply"
          >
            Use these types
          </Raised>
        </div>
      </div>
      {resting && restingType && <TypePreview type={restingType} rect={resting.rect} id={previewId} />}
    </Dialog>
  );
}
