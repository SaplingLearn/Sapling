"use client";

/**
 * A choice drawn as tiles instead of a dropdown or a switch: every option
 * side by side, each with its words (and, for the style, a small picture).
 * One is always chosen, so it is a radio group: arrow keys move the choice,
 * as they do in any radio group.
 *
 * The quiz home uses it for what a quiz is on, its style and its length;
 * the Advanced panel for the style and the length.
 */

import React from "react";
import {
  BookOpen,
  Calculator,
  CalendarCheck,
  ClipboardList,
  Footprints,
  Lightbulb,
  Link2,
  SlidersHorizontal,
  Target,
  Zap,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/cn";
import type { QuizV2Preset } from "@/lib/quizV2/types";

export interface ChoiceTile {
  key: string;
  label: React.ReactNode;
  /** The muted line under the label. */
  sub?: string;
  icon?: LucideIcon;
}

export interface ChoiceTilesProps {
  options: ChoiceTile[];
  value: string;
  onChange: (key: string) => void;
  labelledBy: string;
  /** The group's testid. */
  testid: string;
  /** Each tile's testid. Default `<testid>-option-<key>`. */
  optionTestid?: (key: string) => string;
  /** `row`: one option per row, the picture beside the words (a narrow
   *  column). `tiles` (default): side by side, wrapping. `compact`: side by
   *  side, small, never wrapping (the length). `stack`: side by side, the
   *  picture over the words, the line under them allowed to wrap (the Study
   *  hub's quiz setup). */
  layout?: "tiles" | "row" | "compact" | "stack";
  className?: string;
}

const GRID = {
  tiles: "grid-cols-[repeat(auto-fit,minmax(--spacing(44),1fr))]",
  row: "grid-cols-1",
  compact: "auto-cols-fr grid-flow-col",
  stack: "grid-cols-[repeat(auto-fit,minmax(--spacing(36),1fr))]",
} as const;

export function ChoiceTiles({
  options,
  value,
  onChange,
  labelledBy,
  testid,
  optionTestid = (key) => `${testid}-option-${key}`,
  layout = "tiles",
  className,
}: ChoiceTilesProps) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const at = Math.max(0, options.findIndex((o) => o.key === value));

  const move = (step: number) => {
    const next = (at + step + options.length) % options.length;
    onChange(options[next].key);
    refs.current[next]?.focus();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowRight" || e.key === "ArrowDown") move(1);
    else if (e.key === "ArrowLeft" || e.key === "ArrowUp") move(-1);
    else return;
    e.preventDefault();
  };

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      onKeyDown={onKeyDown}
      className={cn("grid gap-2", GRID[layout], className)}
      data-testid={testid}
    >
      {options.map((o, i) => {
        const on = i === at;
        const Icon = o.icon;
        return (
          <button
            key={o.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onChange(o.key)}
            className={cn(
              "flex min-w-0 cursor-pointer gap-2.5 rounded-md border text-left",
              "transition-colors duration-(--dur-fast) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
              layout === "tiles" && "flex-row items-center gap-3 px-3 py-2.5",
              layout === "row" && "flex-row items-center px-2.5 py-2",
              layout === "compact" && "flex-col items-center justify-center px-2 py-2 text-center",
              layout === "stack" && "flex-col items-start gap-1 px-3 py-2.5",
              on ? "border-brand-forest bg-sap-50" : "border-border bg-bg-panel hover:border-border-strong hover:bg-bg-soft",
            )}
            data-testid={optionTestid(o.key)}
          >
            {Icon && (
              <span
                aria-hidden="true"
                className={cn(
                  "flex shrink-0 items-center justify-center rounded-sm transition-colors",
                  layout === "row" ? "size-7" : "size-9",
                  on ? "bg-brand-forest text-white" : "bg-bg-soft text-text-dim",
                  // Stacked, the picture is a plain glyph over the words.
                  layout === "stack" && "size-4.5 bg-transparent text-brand-forest",
                )}
              >
                <Icon size={16} strokeWidth={2} />
              </span>
            )}
            <span className={cn("flex min-w-0 flex-col", layout === "compact" && "items-center")}>
              <span
                className={cn(
                  "font-semibold text-text",
                  layout === "row" ? "truncate text-sm" : layout === "compact" ? "text-lg leading-tight tabular-nums" : "truncate text-md",
                )}
              >
                {o.label}
              </span>
              {o.sub && (
                <span
                  className={cn(
                    "text-text-muted",
                    layout === "stack" ? "text-sm leading-snug" : "truncate",
                    layout === "tiles" ? "text-sm" : layout !== "stack" && "text-xs",
                  )}
                >
                  {o.sub}
                </span>
              )}
            </span>
          </button>
        );
      })}
    </div>
  );
}

/** Each style's picture, by the catalog's key. A style the catalog adds
 *  later gets the sliders until it has its own. */
const STYLE_ICON: Record<string, LucideIcon> = {
  ai_next_exam: Target,
  exam_style: ClipboardList,
  learn: Footprints,
  concept: Lightbulb,
  calc: Calculator,
  recall: Zap,
};

export function styleTiles(presets: readonly QuizV2Preset[]): ChoiceTile[] {
  return presets.map((p) => ({
    key: p.key,
    label: p.name,
    sub: p.blurb || undefined,
    icon: STYLE_ICON[p.key] ?? SlidersHorizontal,
  }));
}

/** What a quiz is on: a link's concepts, the course, or an exam. */
export function subjectIcon(key: string): LucideIcon {
  if (key === "linked") return Link2;
  if (key === "course") return BookOpen;
  return CalendarCheck;
}
