"use client";
import React from "react";
import { LayoutGroup, motion, useReducedMotion } from "framer-motion";
import { cn } from "@/lib/cn";

// Shared segmented control (the ONE pill-shaped toggle). Replaces the ad-hoc
// mode/model toggles. Pill shape is correct here — it signals "pick one of these",
// distinct from a rectangular action <Button>. The chosen option is a raised
// panel-coloured pill on the soft track (the app's card surface), not a filled
// colour: a view or filter choice should not outweigh the page's real actions.
// That pill is one element that slides to the new choice (a shared layout
// animation, scoped to this row), so the eye follows the change; it jumps
// under reduced motion.
export function Toggle<T extends string>({
  options,
  value,
  onChange,
  size = "md",
  testid,
  labelledBy,
}: {
  options: { value: T; label: React.ReactNode; title?: string }[];
  value: T;
  onChange: (v: T) => void;
  size?: "sm" | "md";
  /** Container testid; each option gets `${testid}-${value}`. */
  testid?: string;
  /** The id of the row's visible label: the row is then a group named by it,
   *  so a screen reader says what the pressed option is a choice of. */
  labelledBy?: string;
}) {
  const pad = size === "sm" ? "5px 12px" : "7px 15px";
  const fs = size === "sm" ? 12 : 13;
  // Each row's pill is its own: two Toggles on a page never trade pills.
  const group = React.useId();
  const reduce = useReducedMotion();
  return (
    <LayoutGroup id={group}>
    <div
      data-testid={testid}
      role={labelledBy ? "group" : undefined}
      aria-labelledby={labelledBy}
      className="isolate inline-flex bg-bg-soft rounded-[var(--r-full)] p-[3px] gap-0.5 flex-wrap"
    >
      {options.map((o) => {
        const on = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            onClick={() => onChange(o.value)}
            title={o.title}
            aria-pressed={on}
            data-testid={testid ? `${testid}-${o.value}` : undefined}
            className={cn("relative rounded-[var(--r-full)] border-0 bg-transparent cursor-pointer [transition:color_var(--dur-fast)_var(--ease)] font-sans", on ? "font-semibold text-text" : "font-medium text-text-dim hover:text-text")} style={{ padding: pad, fontSize: fs }}
          >
            {on && (
              <motion.span layoutId="toggle-pill" aria-hidden="true" data-toggle-pill=""
                className="absolute inset-0 z-0 rounded-[var(--r-full)] bg-bg-panel shadow-sm"
                transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 40, mass: 0.9 }} />
            )}
            {/* Above every option's pill: one passing by never covers a label. */}
            <span className="relative z-[1]">{o.label}</span>
          </button>
        );
      })}
    </div>
    </LayoutGroup>
  );
}
