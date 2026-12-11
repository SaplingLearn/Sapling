"use client";
// The line every capped concept list or map shows (lib/conceptCap.ts): it
// says there is a limit and how to see past it. "Showing 20 of 63 concepts ·
// Show all"; once expanded, "Showing all 63 concepts · Show fewer". Nothing
// at all for a course under the cap.
import React from "react";
import { cn } from "@/lib/cn";
import { CONCEPTS_SHOWN } from "@/lib/conceptCap";
import { SECTION_ACTION } from "@/components/learn/tutor/SectionAction";

export function ConceptCapNote({ total, shown, expanded, capable, onToggle, className, testId = "concept-cap-note" }: {
  total: number;
  shown: number;
  expanded: boolean;
  /** Whether the list is over the cap at all (else nothing renders). */
  capable: boolean;
  onToggle: () => void;
  className?: string;
  testId?: string;
}) {
  if (!capable) return null;
  return (
    <p role="status" data-testid={testId} className={cn("m-0 flex flex-wrap items-baseline gap-x-2 text-sm text-text-muted", className)}>
      <span>
        {expanded ? `Showing all ${total} concepts` : `Showing ${shown} of ${total} concepts`}
      </span>
      <span aria-hidden="true">·</span>
      <button type="button" className={cn(SECTION_ACTION, "p-0 text-sm")} onClick={onToggle} aria-expanded={expanded}
        data-testid={`${testId}-toggle`}>
        {expanded ? "Show fewer" : "Show all"}
      </button>
    </p>
  );
}

export { CONCEPTS_SHOWN };
