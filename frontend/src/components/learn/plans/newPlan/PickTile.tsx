"use client";
// One concept on New plan's picker: the Study roadmap's tile face (its ring,
// name and level, on one line where the tile is wide enough) with a pick box. Picked: the sap tint with a forest ring and
// a checked box. Not picked: no fill, a hairline, an empty box, the words
// muted (never an opacity dim on text). The ring is never faded: it is how a
// student reads a concept's level before picking it, and at the old 0.3
// opacity a not-started ring measured 1.29:1 (WCAG 1.4.11 asks 3:1). The
// empty box's border is --ink-400 (3.55:1; --border-strong was 1.42:1).
// "Needed first" rides a prerequisite the plan adds for a picked concept.
import React from "react";
import { RoadmapRing } from "@/components/study/RoadmapParts";
import { SC } from "@/components/study/studyModel";
import { cn } from "@/lib/cn";
import { CheckIcon, EdgeTag } from "./bits";
import { levelLine, type PickConcept } from "./model";

export function PickTile({ concept, selected, needed, onToggle }: {
  concept: PickConcept;
  selected: boolean;
  /** Added because a picked concept builds on it. */
  needed: boolean;
  onToggle: () => void;
}) {
  return (
    <div className="relative min-w-0">
      <button type="button" aria-pressed={selected} onClick={onToggle} data-testid={`new-plan-concept-${concept.id}`}
        data-needed={needed || undefined}
        className={cn(
          "flex h-full w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md border-0 px-2.5 py-2 text-left font-sans text-inherit",
          "[transition:background-color_var(--dur-fast)_var(--ease),_box-shadow_var(--dur-fast)_var(--ease)]",
          selected
            ? "bg-sap-100 shadow-[inset_0_0_0_--spacing(0.375)_var(--brand-forest)]"
            : "bg-transparent shadow-[inset_0_0_0_--spacing(0.25)_var(--border)] hover:bg-bg-soft",
        )}>
        <RoadmapRing concept={concept} />
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
          <span className={cn("min-w-0 text-md leading-[1.25] font-semibold", selected ? "text-text" : "text-text-muted")}>{concept.name}</span>
          <span className={cn("text-xs whitespace-nowrap", !selected && "text-text-muted")} style={selected ? { color: SC[concept.st] } : undefined}>
            {levelLine(concept)}
          </span>
        </span>
        <span aria-hidden="true"
          className={cn(
            "box-border grid size-4 shrink-0 place-items-center rounded-xs border-[length:--spacing(0.375)] text-text-on-fill",
            "[transition:background-color_var(--dur-fast)_var(--ease),_border-color_var(--dur-fast)_var(--ease)]",
            selected ? "border-transparent bg-brand-forest" : "border-ink-400 bg-bg-panel",
          )}>
          {selected && <CheckIcon />}
        </span>
      </button>
      {needed && <EdgeTag tone="needed">Needed first</EdgeTag>}
    </div>
  );
}
