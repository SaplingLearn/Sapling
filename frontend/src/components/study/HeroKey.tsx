"use client";
/**
 * The readiness key on the green hero: a square per concept, and a legend
 * entry per state that has any.
 *
 * On the green fill a square says its state by how much of it is filled, not
 * by a status colour: the app's green, amber and red sit too close to the
 * olive under them to be told apart (the mastery green is nearly the fill
 * itself). Every mark is the block's own white (--sidenav-fg, 4.85:1 on the
 * olive), as a full square (mastered), a half (learning), a quarter
 * (struggling) or the outline alone (not started), so the four differ in
 * shape and none depends on a tint that would fall under 3:1. Each square is
 * still named "<concept> · <state>", and the legend spells the states out.
 *
 * A square selects its concept (Up Next follows it); a legend entry filters
 * the concept list by its state. The `data-flip` keys let the hub's useFlip
 * move and crossfade them on a change of exam (./ReadinessHero.tsx).
 */
import React from "react";
import { cn } from "@/lib/cn";
import { STATUS_ORDER, squaresOrder, stLabel, type Concept, type Status } from "./studyModel";

/** How much of a mark is filled, by state: all, half, a quarter, none. */
const LEVEL_FILL: Record<Status, string> = {
  mastered: "bg-sidenav-fg",
  progress: "bg-linear-to-t from-sidenav-fg from-50% to-transparent to-50%",
  review: "bg-linear-to-t from-sidenav-fg from-25% to-transparent to-25%",
  new: "bg-transparent",
};
const ON_GREEN_FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidenav-fg";

/** A state's mark on the green fill, as classes (the caller sets its size). */
export const levelMark = (st: Status) => cn("box-border shrink-0 rounded-xs border border-sidenav-fg", LEVEL_FILL[st]);

/** What the key needs of a concept. */
type KeyConcept = Pick<Concept, "id" | "name" | "st" | "m" | "ladder">;

function Square({ concept, selected, onToggle }: { concept: KeyConcept; selected: boolean; onToggle: () => void }) {
  const label = `${concept.name} · ${stLabel(concept.st, concept.ladder)}`;
  return (
    <button type="button" title={label} aria-label={label} aria-pressed={selected} data-level={concept.st} onClick={onToggle}
      data-flip={`square:${concept.id}`} data-flip-how="fade"
      className={cn(levelMark(concept.st), "size-(--band-square) cursor-pointer p-0 transition-transform duration-(--dur-fast) hover:scale-115", ON_GREEN_FOCUS,
        selected && "outline-2 outline-offset-1 outline-sidenav-fg")} />
  );
}

/** One legend entry: the state's mark, how many concepts are in it, and its name. */
function LegendChip({ status, count, on, ladder, onToggle }: { status: Status; count: number; on: boolean; ladder: boolean; onToggle: () => void }) {
  return (
    // Positioned: its count is placed (and crossfaded) inside it.
    <button type="button" aria-pressed={on} title="Highlight these in the concept list" data-flip={`legend:${status}`} onClick={onToggle}
      className={cn("relative inline-flex h-(--band-chip-h) cursor-pointer items-center gap-1.5 rounded-full border-0 px-2 font-sans text-(length:--band-legend-fs) text-sidenav-fg transition-colors duration-(--dur-fast)",
        ON_GREEN_FOCUS, on ? "bg-sidenav-wash-strong" : "bg-transparent hover:bg-sidenav-wash")}>
      <span aria-hidden="true" className={cn(levelMark(status), "size-(--band-legend-mark)")} />
      <span><span key={count} data-flip={`count:${status}:${count}`} data-flip-how="fade">{count}</span> {stLabel(status, ladder).toLowerCase()}</span>
    </button>
  );
}

export function HeroKey({ concepts, selectedId, level, onSelect, onLevel }: {
  concepts: KeyConcept[];
  /** The clicked concept, if any. */
  selectedId: string | null;
  /** The legend's state filter. */
  level: Status | null;
  onSelect: (conceptId: string | null) => void;
  onLevel: (level: Status | null) => void;
}) {
  const ladder = concepts.some(t => t.ladder);
  const counts = STATUS_ORDER.map(k => ({ k, n: concepts.filter(t => t.st === k).length }));
  return (
    <div className="flex flex-wrap items-center gap-x-(--band-gap) gap-y-(--band-gap-sm)">
      {/* A group of buttons, not an image: an image's content is one picture
          to assistive tech, so the squares inside it could not be reached
          (axe nested-interactive). The percentage is the figure above, in text. */}
      <div role="group" aria-label="Concepts" className="flex flex-wrap gap-(--band-squares-gap)">
        {squaresOrder(concepts).map(t => (
          <Square key={t.id} concept={t} selected={t.id === selectedId} onToggle={() => onSelect(t.id === selectedId ? null : t.id)} />
        ))}
      </div>
      {/* Only the states the concepts are in (and the one being filtered on):
          "0 mastered" says nothing the squares do not. */}
      <div className="-ml-1 flex flex-wrap gap-x-0.5 gap-y-1">
        {counts.filter(c => c.n > 0 || c.k === level).map(({ k, n }) => (
          <LegendChip key={k} status={k} count={n} on={level === k} ladder={ladder} onToggle={() => onLevel(level === k ? null : k)} />
        ))}
      </div>
    </div>
  );
}
