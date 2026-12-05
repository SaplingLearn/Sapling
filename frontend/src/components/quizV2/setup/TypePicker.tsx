"use client";

/**
 * The question-types menu (Phase 3 step 11; `Quiz Setup.dc.html` frames 5–6).
 *
 * Twenty-six types is too many for a row of chips, and the handoff's answer
 * is the right one: a modal where the five presets do the choosing for
 * almost everyone, the groups make the long tail scannable, and the count in
 * the footer tells a student what they have actually got.
 *
 * **A preset is a starting point, not a mode.** Picking one fills the
 * selection; touching any single type after that turns the choice into
 * "Custom mix" rather than silently leaving a preset name over a set that no
 * longer matches it. That is the whole reason the draft is separate from the
 * applied value — Cancel has to be able to put back exactly what was there.
 *
 * **Exam pick says where a type came from.** With the exam preset chosen,
 * every type it contributed is badged, so a student who then unticks one can
 * see what they are turning off. §16.4: the preset weights the formats the
 * exam uses, and when there is no past exam to read it falls back to the
 * general exam weights AND SAYS SO — which is the panel at the top, not a
 * silent downgrade.
 */

import React from "react";
import { createPortal } from "react-dom";

import { useOverlayBehaviour } from "@/components/Dialog";
import { cn } from "@/lib/cn";

import { quizStyles as q } from "../kit";
import type { QuizV2Config, QuizV2Preset, QuizV2TypeInfo } from "@/lib/quizV2/types";

import { HowToAnswer } from "../previews/HowToAnswer";
import { EXAM_PRESET, PRESET_ICONS, SPARK, TYPE_ICONS } from "./icons";

/** The handoff never shows "Custom mix" as a tile — it is what the picker
 *  becomes when you deviate, so it is a label rather than a choice. */
const HIDDEN_PRESETS = ["custom"];

export function Glyph({
  d,
  className,
  filled = false,
  size = 18,
}: {
  d?: string;
  className?: string;
  filled?: boolean;
  size?: number;
}) {
  if (!d) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke={filled ? "none" : "currentColor"}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      <path d={d} />
    </svg>
  );
}

/** The types the catalog puts in each group, in the catalog's own order. */
export function groupedTypes(
  config: QuizV2Config,
): { name: string; types: QuizV2TypeInfo[] }[] {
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
  const match = presets.find((p) => [...p.types].sort().join(",") === wanted);
  return match?.key ?? "custom";
}

/** §16.4's fallback, said out loud. */
export const EXAM_WHY = [
  "Weighted toward the formats exams actually use: applied questions, data, and cases.",
  "No past paper of yours has been read yet, so these are the general exam weights.",
  "Change any type below and this becomes your own mix.",
];

function PresetTile({
  preset,
  on,
  onPick,
}: {
  preset: QuizV2Preset;
  on: boolean;
  onPick: () => void;
}) {
  const exam = preset.key === EXAM_PRESET;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={on}
      onClick={onPick}
      className={cn(
        "flex min-w-0 flex-col items-center justify-center gap-0.5 rounded-md border px-2.5 py-3 text-center transition-colors",
        exam
          ? on
            ? "border-info bg-info text-bg"
            : "border-info bg-info-soft text-text hover:brightness-[0.98]"
          : on
            ? "border-accent bg-sap-100 text-text"
            : "border-border bg-bg-panel text-text hover:bg-bg-subtle",
      )}
      data-testid={`quiz-v2-preset-${preset.key}`}
    >
      <span className="flex items-center justify-center gap-1.5 self-stretch">
        <Glyph d={PRESET_ICONS[preset.key]} filled={exam} className="shrink-0" />
        <span className="min-w-0 text-base font-semibold leading-tight text-balance">
          {preset.name}
        </span>
      </span>
      {preset.blurb && (
        <span className={cn("max-w-full truncate text-sm", on && exam ? "text-bg" : "text-text-muted")}>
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
  onToggle,
  onPreview,
}: {
  type: QuizV2TypeInfo;
  on: boolean;
  examPick: boolean;
  onToggle: () => void;
  onPreview: (key: string | null) => void;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onToggle}
      onMouseEnter={() => onPreview(type.key)}
      onMouseLeave={() => onPreview(null)}
      onFocus={() => onPreview(type.key)}
      onBlur={() => onPreview(null)}
      className={cn(
        "relative flex min-h-13 items-center gap-2.5 rounded-sm border px-3 py-2 text-left transition-colors",
        on ? "border-accent bg-sap-100" : "border-border bg-bg-panel hover:bg-bg-subtle",
      )}
      data-testid={`quiz-v2-type-${type.key}`}
    >
      <span
        className={cn(
          "grid size-7.5 shrink-0 place-items-center rounded-xs",
          on ? "bg-sap-100 text-accent" : "bg-bg-subtle text-text-muted",
        )}
      >
        <Glyph d={TYPE_ICONS[type.key]} size={16} />
      </span>
      <span className="min-w-0 flex-1 text-base font-medium leading-tight">{type.name}</span>
      {/* The tick is rendered only when it is true. A transparent one still
          reaches a screen reader's text, and "Multiple choice ✓" read out
          for a type that is OFF is the opposite of the fact. */}
      <span
        className={cn(
          "grid size-5 shrink-0 place-items-center rounded-xs border text-2xs",
          on ? "border-accent bg-accent text-bg" : "border-border bg-bg-panel",
        )}
        aria-hidden="true"
      >
        {on ? "✓" : ""}
      </span>
      {examPick && (
        <span
          className="absolute -top-2 right-2 inline-flex h-4.5 items-center rounded-full bg-info px-1.5 text-2xs font-semibold text-bg"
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
  onApply: (next: { types: string[]; preset: string }) => void;
  onClose: () => void;
}

export function TypePicker({ config, value, preset, onApply, onClose }: TypePickerProps) {
  const [draft, setDraft] = React.useState<string[]>(value);
  const [draftPreset, setDraftPreset] = React.useState<string>(preset);
  const [hovered, setHovered] = React.useState<string | null>(null);
  const titleId = React.useId();
  const { mounted, panelRef, onKeyDown } = useOverlayBehaviour({ open: true, onClose });

  const presets = config.presets.filter((p) => !HIDDEN_PRESETS.includes(p.key));
  const examTypes = config.presets.find((p) => p.key === EXAM_PRESET)?.types ?? [];
  const showWhy = draftPreset === EXAM_PRESET;

  const pickPreset = (next: QuizV2Preset) => {
    setDraft([...next.types]);
    setDraftPreset(next.key);
  };

  const toggle = (key: string) => {
    const next = draft.includes(key) ? draft.filter((k) => k !== key) : [...draft, key];
    setDraft(next);
    // A hand-picked set is a custom mix — unless it happens to BE a preset,
    // in which case saying so is more use than inventing a difference.
    setDraftPreset(presetFor(config.presets, next));
  };

  if (!mounted) return null;

  return createPortal(
    <div
      onClick={onClose}
      onKeyDown={onKeyDown}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-scrim p-6"
    >
      <div
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[85vh] w-full max-w-235 flex-col overflow-hidden rounded-lg bg-bg shadow-lg outline-none"
        data-testid="quiz-v2-type-picker"
      >
        <div className="flex items-start gap-4 px-7 pb-4 pt-6">
          <h2 id={titleId} className="flex-1 font-serif text-2xl text-text">
            Question types
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="grid size-9 place-items-center rounded-xs text-text-muted hover:bg-bg-subtle"
            data-testid="quiz-v2-type-picker-close"
          >
            ×
          </button>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-4.5 overflow-y-auto px-7 pb-5 pt-1.5">
          <div
            role="radiogroup"
            aria-label="Preset"
            className="grid gap-2.5"
            style={{ gridTemplateColumns: `repeat(${presets.length}, minmax(0, 1fr))` }}
          >
            {presets.map((p) => (
              <PresetTile
                key={p.key}
                preset={p}
                on={draftPreset === p.key}
                onPick={() => pickPreset(p)}
              />
            ))}
          </div>

          {showWhy && (
            <div
              className="flex flex-col gap-3 rounded-md border border-info bg-info-soft p-4.5"
              data-testid="quiz-v2-type-picker-why"
            >
              <span className="inline-flex items-center gap-2 text-base font-semibold text-info">
                <Glyph d={SPARK} filled />
                Why these types
              </span>
              {EXAM_WHY.map((line) => (
                <span key={line} className="flex gap-2.5 text-md leading-relaxed text-text">
                  <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-info" />
                  <span className="text-pretty">{line}</span>
                </span>
              ))}
            </div>
          )}

          {groupedTypes(config).map((group) => (
            <div key={group.name} className="flex flex-col gap-2">
              <span className="text-2xs font-medium uppercase tracking-[0.14em] text-text-muted">
                {group.name}
              </span>
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
                {group.types.map((type) => (
                  <TypeTile
                    key={type.key}
                    type={type}
                    on={draft.includes(type.key)}
                    examPick={showWhy && examTypes.includes(type.key)}
                    onToggle={() => toggle(type.key)}
                    onPreview={setHovered}
                  />
                ))}
              </div>
            </div>
          ))}

          {/* The handoff floats this beside the hovered tile. Here it is a
              fixed slot at the end: a floating card that follows the pointer
              cannot be reached by a student reading with the keyboard, and
              focus opens this one too. */}
          {hovered && (
            <HowToAnswer
              type={hovered}
              typeName={config.types.find((t) => t.key === hovered)?.name}
              playing={false}
              className="rounded-md border border-border p-3"
            />
          )}
        </div>

        <div className="flex items-center gap-3 border-t border-border bg-bg-panel px-7 py-4">
          <span className="flex-1 text-md text-text" data-testid="quiz-v2-type-count">
            <strong>{draft.length}</strong> out of {config.types.length} types chosen
          </span>
          <button
            type="button"
            onClick={onClose}
            className={cn(
              "inline-flex h-12 items-center rounded-md border-[1.5px] border-border bg-bg-panel px-5 text-base font-semibold text-text",
              "[--raise:var(--raise-neutral)]",
              q.raised,
            )}
            data-testid="quiz-v2-type-picker-cancel"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={draft.length === 0}
            onClick={() => onApply({ types: draft, preset: draftPreset })}
            className={cn(
              "inline-flex h-12 items-center rounded-md bg-accent px-7 text-base font-bold text-accent-fg",
              "[--raise:var(--raise-accent)] disabled:opacity-60",
              q.raised,
            )}
            data-testid="quiz-v2-type-picker-apply"
          >
            Use these types
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
