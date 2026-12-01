"use client";
// One concept as Chat.dc.html's `.x-ctile` draws it: a ring filled to the
// skill in its tier's state colour, a check once mastered, the name, and the
// level in the tier's ink. The tiers and words are the map's (`meterTier`,
// `tierWord`), so a tile and the map never disagree on the level.
import React from "react";
import { cn } from "@/lib/cn";
import { tierWord } from "@/lib/levels";
import { meterTier } from "../tutor/TutorPages";

const CIRCUMFERENCE = 72.3; // 2π × 11.5, the ring's radius
/** The ring's colour per tier, and the level line's (the design's `tone`/`ink`). */
export const TIER_TONE: Record<string, string> = { mastered: "var(--state-mastery)", learning: "var(--state-progress)", struggling: "var(--state-struggle)" };
const TEXT: Record<string, string> = { mastered: "text-sap-600", learning: "text-warn", struggling: "text-err" };

export function conceptStatus(score: number | null, ladder: boolean): string {
  const word = tierWord(meterTier(score, ladder), ladder);
  return score == null ? word : `${word} · ${Math.round(Math.max(0, Math.min(1, score)) * 100)}%`;
}

export function ConceptTile({ name, score, ladder, tag, current = false, status, onClick, testId }: {
  name: string;
  score: number | null;
  /** The loop's skill ladder (the map's words) rather than mastery tiers. */
  ladder: boolean;
  /** A short chip on the right ("Now", "Done", "New"). */
  tag?: string | null;
  current?: boolean;
  /** Replaces the level line (the summary's "Getting started → Developing"). */
  status?: string;
  onClick?: () => void;
  testId?: string;
}) {
  const tier = meterTier(score, ladder);
  const tone = TIER_TONE[tier] ?? "var(--state-neutral)";
  const fill = score == null ? 0 : Math.max(0, Math.min(1, score));
  const mastered = tier === "mastered";
  const body = (
    <>
      <span className="relative size-7 flex-none" aria-hidden="true">
        <svg width="28" height="28" viewBox="0 0 28 28" className="block -rotate-90">
          <circle cx="14" cy="14" r="11.5" fill="none" stroke="var(--bg-soft)" strokeWidth="3" />
          <circle cx="14" cy="14" r="11.5" fill="none" strokeWidth="3" strokeLinecap="round"
            style={{ stroke: tone, strokeDasharray: `${(fill * CIRCUMFERENCE).toFixed(1)} ${CIRCUMFERENCE}` }} />
          <circle cx="14" cy="14" r="7.5" style={{ fill: score == null ? "transparent" : tone }} />
        </svg>
        {mastered && (
          <svg className="absolute inset-0 m-auto" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12.5l4.5 4.5L19 7.5" />
          </svg>
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-md leading-tight font-semibold text-text">{name}</span>
        <span className={cn("truncate text-sm", TEXT[tier] ?? "text-text-muted")}>{status ?? conceptStatus(score, ladder)}</span>
      </span>
      {tag && (
        <span className={cn("inline-flex h-[18px] flex-none items-center rounded-full px-2 text-sm font-semibold whitespace-nowrap",
          current ? "bg-brand-forest text-white" : "bg-bg-soft text-text-dim")}>{tag}</span>
      )}
    </>
  );
  const cls = cn("flex w-full items-center gap-2.5 rounded-md border px-[11px] py-[9px] text-left font-sans",
    current ? "border-brand-forest bg-bg-panel" : "border-transparent bg-bg-subtle", onClick && "cursor-pointer transition-colors hover:bg-bg-soft");
  return onClick
    ? <button type="button" className={cls} onClick={onClick} data-testid={testId} aria-current={current ? "step" : undefined}>{body}</button>
    : <div className={cls} data-testid={testId} aria-current={current ? "step" : undefined}>{body}</div>;
}
