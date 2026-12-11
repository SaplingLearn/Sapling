"use client";
// A concept's ring and level words as Chat.dc.html's `.x-ctile` draws them
// (the artifacts' plan, summary and thumbnails): a ring filled to the skill in
// its tier's state colour, a check once mastered, and the level in the tier's
// ink. The tiers and words are the map's (`meterTier`, `tierWord`), so a ring
// and the map never disagree on the level.
import React from "react";
import { tierWord } from "@/lib/levels";
import { meterTier } from "../tutor/TutorPages";

const CIRCUMFERENCE = 72.3; // 2π × 11.5, the ring's radius
/** The ring's colour per tier, and the level line's (the design's `tone`/`ink`). */
export const TIER_TONE: Record<string, string> = { mastered: "var(--state-mastery)", learning: "var(--state-progress)", struggling: "var(--state-struggle)" };
const TEXT: Record<string, string> = { mastered: "text-sap-600", learning: "text-warn", struggling: "text-err" };

/** A tier's text ink (`text-text-muted` before a measurement). */
export function tierInk(score: number | null, ladder: boolean): string {
  return TEXT[meterTier(score, ladder)] ?? "text-text-muted";
}

export function conceptStatus(score: number | null, ladder: boolean): string {
  const word = tierWord(meterTier(score, ladder), ladder);
  return score == null ? word : `${word} · ${Math.round(Math.max(0, Math.min(1, score)) * 100)}%`;
}

/** The ring: filled to the skill in its tier's colour, a check once mastered. */
export function ConceptRing({ score, ladder }: { score: number | null; ladder: boolean }) {
  const tier = meterTier(score, ladder);
  const tone = TIER_TONE[tier] ?? "var(--state-neutral)";
  const fill = score == null ? 0 : Math.max(0, Math.min(1, score));
  return (
    <span className="relative size-7 flex-none" aria-hidden="true">
      <svg width="28" height="28" viewBox="0 0 28 28" className="block -rotate-90">
        <circle cx="14" cy="14" r="11.5" fill="none" stroke="var(--bg-soft)" strokeWidth="3" />
        <circle cx="14" cy="14" r="11.5" fill="none" strokeWidth="3" strokeLinecap="round"
          style={{ stroke: tone, strokeDasharray: `${(fill * CIRCUMFERENCE).toFixed(1)} ${CIRCUMFERENCE}` }} />
        <circle cx="14" cy="14" r="7.5" style={{ fill: score == null ? "transparent" : tone }} />
      </svg>
      {tier === "mastered" && (
        <svg className="absolute inset-0 m-auto" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="var(--text-on-fill)" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5 12.5l4.5 4.5L19 7.5" />
        </svg>
      )}
    </span>
  );
}
