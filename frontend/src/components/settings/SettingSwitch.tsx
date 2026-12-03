"use client";
import React from "react";
import { cn } from "@/lib/cn";

/**
 * The settings on/off switch: a real `<button role="switch">`, so it is
 * focusable, keyboard-operable and announces its state. Name it with
 * `ariaLabelledBy` (the id of its visible label).
 */
export function SettingSwitch({
  on,
  onChange,
  disabled = false,
  ariaLabelledBy,
  testId,
}: {
  on: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  ariaLabelledBy?: string;
  testId?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-labelledby={ariaLabelledBy}
      data-testid={testId}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cn("shrink-0 w-9 h-5 p-0 border-0 rounded-[var(--r-full)] relative [transition:all_var(--dur)_var(--ease)]", on ? "bg-accent" : "bg-bg-soft", disabled ? "cursor-not-allowed" : "cursor-pointer", disabled ? "opacity-50" : "opacity-100")}
    >
      <span
        aria-hidden
        className={cn("absolute top-0.5 w-4 h-4 rounded-[50%] bg-accent-fg shadow-sm [transition:all_var(--dur)_var(--ease)]", on ? "left-4.5" : "left-0.5")}
      />
    </button>
  );
}
