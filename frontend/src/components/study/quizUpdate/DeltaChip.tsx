"use client";

import React from "react";

import { Chip } from "@/components/ui";
import { cn } from "@/lib/cn";
import { chipLabel, type ConceptMove } from "./timeline";
import s from "./QuizUpdate.module.css";

/** The hub's small chip: the app's `Chip` at the size of a tile's tag, so it
 *  can ride a tile's edge and sit in an activity row's line of text. */
export const HUB_CHIP = "px-2 py-px text-xs font-semibold whitespace-nowrap";

const VARIANT = { gain: "accent", loss: "err", steady: "neutral" } as const;

/**
 * "+14%" green, "−6%" coral, a quiet grey "Steady". Never an alarm colour and
 * never an exclamation mark: a loss is information, not a scolding (§8.6).
 * The colours are the app's chip variants, as the readiness trend's are.
 */
export function DeltaChip({ move, pop, testId }: { move: ConceptMove; pop?: boolean; testId?: string }) {
  return (
    <Chip
      variant={VARIANT[move.kind]}
      data-testid={testId}
      className={cn(HUB_CHIP, pop && cn(s.pop, "[animation-duration:350ms]"))}
    >
      {chipLabel(move)}
    </Chip>
  );
}
