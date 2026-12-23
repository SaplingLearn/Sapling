"use client";
import React from "react";
import { cn } from "@/lib/cn";

/**
 * How much of a daily AI limit is used, as a thin bar. Shared by Settings →
 * AI plan (the student's own) and the admin's AI plan screens. The fill turns
 * warning at 80% and error at the limit. `label` names the bar for assistive
 * tech, which reads the value as "62% of today's limit"; the visible wording
 * is the caller's. The track is the one the app's other progress bars use.
 */
export function AiUsageMeter({
  share,
  label,
  size = "md",
  testid,
  valueText,
}: {
  /** 0..1 */
  share: number;
  label: string;
  /** What assistive tech reads as the value; defaults to "62% of today's limit". */
  valueText?: string;
  size?: "sm" | "md";
  testid?: string;
}) {
  const pct = Math.round(Math.min(Math.max(share, 0), 1) * 100);
  const tone = share >= 1 ? "bg-err" : share >= 0.8 ? "bg-warn" : "bg-accent";
  return (
    <div
      role="meter"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      aria-valuetext={valueText ?? `${pct}% of today's limit`}
      data-testid={testid}
      className={cn("w-full overflow-hidden rounded-full bg-bg-soft", size === "sm" ? "h-1.5" : "h-2")}
    >
      <div
        className={cn("h-full rounded-full [transition:width_var(--dur-slow)_var(--ease)] motion-reduce:transition-none", tone)}
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}
