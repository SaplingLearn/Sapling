"use client";
/**
 * The grey bar at the foot of the concept column (design "Direction A"): the
 * concept "Do this next" is about (the clicked one, else the head of the
 * queue), with its mastery ring, its state and why it was picked, the gap
 * reason when a concept it rests on is not proficient yet, what it rests on,
 * and "Open in graph" (the Dashboard's map on that concept; hidden while the
 * map's nav gate hides it). Its foot lines up with the tools column's.
 */
import React from "react";
import { HandoffLink } from "@/components/ui/HandoffLink";
import { handoffTreeHref } from "@/lib/learningHandoffs";
import type { PlannedConcept } from "@/lib/quiz/types";
import { focusNote } from "./heroModel";
import { WarnIcon } from "./hubUi";
import { RoadmapRing } from "./RoadmapParts";
import type { Concept } from "./studyModel";

export function SelectedConceptBar({ concept, planned, prereqs, graphShown, onNavigate }: {
  concept: Concept;
  planned: PlannedConcept | null;
  /** The concepts it rests on, as the graph has them. */
  prereqs: Concept[];
  /** False while the map's nav gate hides it. */
  graphShown: boolean;
  onNavigate: (href: string) => void;
}) {
  return (
    <div data-testid="selected-concept" className="flex shrink-0 items-center gap-3 rounded-lg bg-bg-subtle px-4 py-3.5">
      <span className="flex shrink-0 [&_svg]:size-7"><RoadmapRing concept={concept} /></span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-base font-semibold">{concept.name}</span>
        <span className="text-md leading-snug text-text-dim">{focusNote(concept, planned)}</span>
        {concept.gap ? (
          <span data-testid="focus-gap-warning" className="flex items-start gap-1.5 text-sm leading-snug text-text-dim">
            <WarnIcon size={14} />
            <span>{concept.gap}</span>
          </span>
        ) : prereqs.length > 0 && (
          <span className="truncate text-sm text-text-muted">Builds on {prereqs.map(p => p.name).join(", ")}</span>
        )}
      </div>
      {graphShown && (
        <HandoffLink variant="plain" href={handoffTreeHref({ nodeId: concept.id })} testId="selected-concept-graph"
          className="shrink-0 text-md font-semibold" onNavigate={onNavigate}>
          Open in graph
        </HandoffLink>
      )}
    </div>
  );
}
