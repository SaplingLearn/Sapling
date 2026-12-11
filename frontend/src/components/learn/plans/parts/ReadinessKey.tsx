"use client";
// The readiness squares and legend (boards 1, 9, 10), read-only: the Study
// hub's own key (study/ConceptKey.tsx), so the two never drift. A concept is
// drawn by its level (lib/levels.ts), ordered Proficient first and, within a
// level, by its score.
import React from "react";
import { ConceptKey, type KeyConcept } from "@/components/study/ConceptKey";
import { cn } from "@/lib/cn";
import type { SkillLevel } from "@/lib/levels";
import { LEVEL_STATUS } from "./levels";

export type ReadinessConcept = { id: string; name: string; level: SkillLevel; score?: number | null };

export function ReadinessKey({ concepts, lead, legend = true, className, squaresClassName, testId = "plan-readiness" }: {
  concepts: readonly ReadinessConcept[];
  /** A bold line above the squares ("2 of 6 ready"). */
  lead?: React.ReactNode;
  /** The legend under the squares (board 10's cards show the squares alone). */
  legend?: boolean;
  className?: string;
  /** The squares' row (board 10 aligns it to the end). */
  squaresClassName?: string;
  testId?: string;
}) {
  const keyed: KeyConcept[] = concepts.map((c) => ({ id: c.id, name: c.name, st: LEVEL_STATUS[c.level], m: (c.score ?? 0) * 100, ladder: true }));
  return (
    <ConceptKey concepts={keyed} legend={legend} className={cn("gap-2", className)} squaresClassName={squaresClassName} testId={testId}
      lead={lead != null ? <b className="text-md font-semibold text-text">{lead}</b> : undefined} />
  );
}
