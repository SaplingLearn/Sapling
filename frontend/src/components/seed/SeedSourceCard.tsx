"use client";
import React from "react";
import { Chip } from "@/components/ui/Chip";
import { cn } from "@/lib/cn";
import type { SeedSource } from "@/lib/types";
import { contentChips } from "./seedSummary";

/** What makes a card one choice of a `SeedSourcePicker`'s radiogroup. */
export interface SeedSourceRadio {
  checked: boolean;
  onSelect: () => void;
  /** Roving: 0 on the checked card (or the first), -1 on the rest. */
  tabIndex: number;
  onKeyDown?: React.KeyboardEventHandler<HTMLDivElement>;
}

export interface SeedSourceCardProps {
  source: SeedSource;
  /** Course codes as chips instead of code · name rows: a picker's card or a
   *  narrow preview. */
  compact?: boolean;
  /** A choice in a radiogroup (see SeedSourcePicker); omitted, the card only reads. */
  radio?: SeedSourceRadio;
  testid?: string;
  /** On the course list (its items are `<li>`s). Default `<testid>-courses`. */
  coursesTestid?: string;
  className?: string;
}

/**
 * One seed source (a major's pack, or the local demo) described the same way
 * wherever it shows (docs/design/seed-unification.md §6): its name, one line
 * about it, what it WILL write as count chips (seedSummary's words), and its
 * courses. The admin dialog's preview and "Will add", the hold screen's
 * "Adding", and each choice of a SeedSourcePicker are this card.
 */
export const SeedSourceCard = React.forwardRef<HTMLDivElement, SeedSourceCardProps>(function SeedSourceCard(
  { source, compact = false, radio, testid, coursesTestid, className },
  ref,
) {
  const id = React.useId();
  const chips = contentChips(source);
  const body = (
    <>
      <div className="flex items-start gap-2.5">
        {radio && (
          <span
            aria-hidden
            className={cn(
              "mt-0.5 w-4 h-4 shrink-0 rounded-full border flex items-center justify-center",
              radio.checked ? "border-accent" : "border-border-strong",
            )}
          >
            {radio.checked && <span className="w-2 h-2 rounded-full bg-accent" />}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span id={`${id}-label`} className="text-base font-semibold text-text">{source.label}</span>
            {source.kind === "demo" && <Chip variant="info">Demo</Chip>}
            {source.local_only && <Chip>Local only</Chip>}
          </div>
          {source.blurb && (
            <p id={`${id}-blurb`} className="text-sm text-text-dim mt-0.5 mb-0 leading-[1.5]">{source.blurb}</p>
          )}
        </div>
      </div>
      {chips.length > 0 && (
        <ul aria-label="What it adds" className="list-none p-0 m-0 mt-2.5 flex flex-wrap gap-1.5" data-testid={testid ? `${testid}-contents` : undefined}>
          {chips.map((c) => (
            <li key={c.key}><Chip variant={c.key === "upcoming" ? "accent" : "neutral"}>{c.text}</Chip></li>
          ))}
        </ul>
      )}
      <CourseList courses={source.courses} compact={compact} testid={coursesTestid ?? (testid ? `${testid}-courses` : undefined)} label={`${source.label} courses`} />
    </>
  );

  const frame = "block rounded-md border p-3.5 text-left";
  if (!radio) {
    return (
      <div ref={ref} data-testid={testid} data-source={source.key} className={cn(frame, "border-border bg-bg-panel", className)}>
        {body}
      </div>
    );
  }
  return (
    <div
      ref={ref}
      role="radio"
      aria-checked={radio.checked}
      aria-labelledby={`${id}-label`}
      aria-describedby={source.blurb ? `${id}-blurb` : undefined}
      tabIndex={radio.tabIndex}
      data-testid={testid}
      data-source={source.key}
      onClick={radio.onSelect}
      onKeyDown={radio.onKeyDown}
      className={cn(
        frame,
        "cursor-pointer [transition:border-color_var(--dur-fast)_var(--ease),background_var(--dur-fast)_var(--ease)]",
        radio.checked ? "border-accent bg-accent-soft" : "border-border bg-bg-panel hover:border-border-strong",
        className,
      )}
    >
      {body}
    </div>
  );
});

function CourseList({ courses, compact, testid, label }: {
  courses: SeedSource["courses"];
  compact: boolean;
  testid?: string;
  label: string;
}) {
  if (courses.length === 0) return null;
  if (compact) {
    return (
      <ul data-testid={testid} aria-label={label} className="list-none p-0 m-0 mt-2 flex flex-wrap gap-x-3 gap-y-1 text-sm text-text-dim">
        {courses.map((c, i) => (
          <li key={`${c.code}-${i}`} title={c.name || undefined}>
            <span className="font-medium text-text">{c.code}</span>
            {c.name ? <span className="sr-only"> · {c.name}</span> : null}
          </li>
        ))}
      </ul>
    );
  }
  return (
    <ul data-testid={testid} aria-label={label} className="list-none p-0 m-0 mt-2.5 grid gap-1 text-sm">
      {courses.map((c, i) => (
        <li key={`${c.code}-${i}`} className="text-text-dim">
          <span className="font-medium text-text">{c.code}</span>
          {c.name ? <> · {c.name}</> : null}
        </li>
      ))}
    </ul>
  );
}
