"use client";
import React from "react";
import type { SeedSource } from "@/lib/types";
import { SeedSourceCard } from "./SeedSourceCard";

export interface SeedSourcePickerProps {
  sources: SeedSource[];
  value: string;
  onChange: (key: string) => void;
  /** The group's accessible name ("Sample data"). */
  label: string;
  /** Course codes as chips: keeps many cards short on a phone. Default true. */
  compact?: boolean;
  disabled?: boolean;
  testid?: string;
}

/**
 * Choose a seed source: a radiogroup of SeedSourceCards (WAI-ARIA radio
 * group). One Tab stop, on the checked card; the arrow keys move AND choose
 * (wrapping), Home / End jump to the ends, Space chooses the focused card.
 * Each card's id is `<testid>-<source key>`.
 */
export function SeedSourcePicker({ sources, value, onChange, label, compact = true, disabled = false, testid }: SeedSourcePickerProps) {
  const refs = React.useRef<(HTMLDivElement | null)[]>([]);
  const checkedIndex = sources.findIndex((s) => s.key === value);
  const tabStop = checkedIndex >= 0 ? checkedIndex : 0;

  const choose = (i: number, focus: boolean) => {
    if (disabled) return;
    const s = sources[i];
    if (!s) return;
    onChange(s.key);
    if (focus) refs.current[i]?.focus();
  };

  const onKeyDown = (i: number) => (e: React.KeyboardEvent<HTMLDivElement>) => {
    const n = sources.length;
    const to = (j: number) => { e.preventDefault(); choose(((j % n) + n) % n, true); };
    switch (e.key) {
      case "ArrowDown":
      case "ArrowRight": return to(i + 1);
      case "ArrowUp":
      case "ArrowLeft": return to(i - 1);
      case "Home": return to(0);
      case "End": return to(n - 1);
      case " ":
      case "Enter": e.preventDefault(); return choose(i, false);
      default: return undefined;
    }
  };

  return (
    <div role="radiogroup" aria-label={label} aria-disabled={disabled || undefined} data-testid={testid} className="grid gap-2">
      {sources.map((s, i) => (
        <SeedSourceCard
          key={s.key}
          ref={(el) => { refs.current[i] = el; }}
          source={s}
          compact={compact}
          testid={testid ? `${testid}-${s.key}` : undefined}
          radio={{
            checked: s.key === value,
            onSelect: () => choose(i, false),
            tabIndex: disabled ? -1 : i === tabStop ? 0 : -1,
            onKeyDown: onKeyDown(i),
          }}
        />
      ))}
    </div>
  );
}
