"use client";
import { LEVEL_TIER, levelFor } from "@/lib/levels";
import React from "react";
import { MASTERY_PALETTE, tierFor, type MasteryTier } from "@/lib/graph/nodeStyle";
import { Button } from "@/components/ui";
import styles from "./tutor.module.css";

/** The mastery tier a meter shows (#866 K21): the map's own tiers (`tierFor`, the
 *  backend's cuts), so a meter, the map and its key never disagree. No score
 *  reads as unexplored. */
export function meterTier(score: number | null | undefined, ladder = false): MasteryTier {
  // On a skill graph (the loop on) the score is the learner model's skill:
  // the ladder's cuts and words (lib/levels.ts), as the map beside it.
  if (ladder) return LEVEL_TIER[levelFor(score)];
  return score == null ? "unexplored" : tierFor(score);
}

/** Mastery as the map colours it: its tier's colour from the map's palette. */
export function masteryTone(score: number | null | undefined, ladder = false): string {
  return MASTERY_PALETTE[meterTier(score, ladder)];
}

export function LoadFailed({ what, onRetry, testId }: { what: string; onRetry: () => void; testId?: string }) {
  return (
    <div role="status" data-testid={testId} className={`${styles.listRow} ${styles.listRowStatic} ${styles.loadFailed}`}>
      <span className={styles.ls}>Couldn&apos;t load {what}.</span>
      <Button size="sm" onClick={onRetry}>Try again</Button>
    </div>
  );
}
