"use client";

import React from "react";

import { cn } from "@/lib/cn";
import { chipLabel, type ConceptMove } from "./timeline";
import s from "./QuizUpdate.module.css";

/**
 * "+14%" green, "−6%" coral, a quiet grey "Steady". Never an alarm colour and
 * never an exclamation mark: a loss is information, not a scolding (§8.6).
 */
export function DeltaChip({ move, pop, testId }: { move: ConceptMove; pop?: boolean; testId?: string }) {
  return (
    <span
      data-testid={testId}
      className={cn(
        "inline-block whitespace-nowrap rounded-full px-2 py-px text-xs font-semibold",
        move.kind === "gain" && "bg-sap-100 text-sap-800",
        move.kind === "loss" && "bg-err-soft text-err-ink",
        move.kind === "steady" && "bg-bg-soft text-text-muted",
        pop && cn(s.pop, "[animation-duration:350ms]"),
      )}
    >
      {chipLabel(move)}
    </span>
  );
}
