"use client";
/**
 * The readiness key: a square per concept and the legend under it (a round
 * dot, the count, the state), as the Study hub's readiness band draws it.
 * Shared with the Tutor's plans (`learn/plans/parts/ReadinessKey.tsx`).
 *
 * Interactive (Study: `onSelect` and `onLevel` given) a square selects its
 * concept and a legend entry filters the roadmap by its state; the `data-flip`
 * keys let the hub's useFlip move and crossfade them (./ReadinessBand.tsx).
 * Read-only (the Tutor) the same squares and legend are plain marks: the
 * squares are one labelled picture and nothing reacts to a pointer.
 */
import React from "react";
import { cn } from "@/lib/cn";
import { StatusDot } from "./hubUi";
import r from "./ReadinessBand.module.css";
import s from "./StudyHub.module.css";
import { STATUS_ORDER, TC, squaresOrder, stLabel, type Concept, type Status } from "./studyModel";

/** What the key needs of a concept. */
export type KeyConcept = Pick<Concept, "id" | "name" | "st" | "m" | "ladder">;

function Square({ concept, selected, faded, onToggle }: { concept: KeyConcept; selected: boolean; faded: boolean; onToggle: () => void }) {
  const label = `${concept.name} · ${stLabel(concept.st, concept.ladder)}`;
  return (
    <button className={`${r.square} ${s.hoverSeg}${faded ? ` ${r.squareFaded}` : ""}${selected ? ` ${r.squareSelected}` : ""}`} onClick={onToggle} title={label} aria-label={label} aria-pressed={selected} data-flip={`square:${concept.id}`} data-flip-how="fade"
      style={faded ? undefined : { background: TC[concept.st] }} />
  );
}

/** One legend entry, the Dashboard mastery legend's: a round dot, the count, the state. */
function LegendChip({ status, count, on, ladder, onToggle }: { status: Status; count: number; on: boolean; ladder: boolean; onToggle: () => void }) {
  return (
    // Positioned: its count is placed (and crossfaded) inside it.
    <button aria-pressed={on} className={on ? `${r.chip} ${r.chipOn}` : `${r.chip} ${s.hoverLegend}`} onClick={onToggle} title="Highlight these on the roadmap" data-flip={`legend:${status}`}>
      <StatusDot st={status} size={7} />
      <span><span key={count} data-flip={`count:${status}:${count}`} data-flip-how="fade">{count}</span> {stLabel(status, ladder)}</span>
    </button>
  );
}

export type ConceptKeyProps = {
  concepts: KeyConcept[];
  /** Study: the clicked concept, if any. */
  selectedId?: string | null;
  /** Study: the legend's status filter. */
  level?: Status | null;
  /** Study: both given, the squares and the legend are buttons. */
  onSelect?: (conceptId: string | null) => void;
  onLevel?: (level: Status | null) => void;
  /** The legend under the squares (default shown). */
  legend?: boolean;
  /** Read-only: shown above the squares (the Tutor's "2 of 6 ready"). */
  lead?: React.ReactNode;
  /** Merged onto the key's root (a utility beats the module's class). */
  className?: string;
  squaresClassName?: string;
  testId?: string;
};

/** Read-only: the squares as one picture, the legend as text. */
function StaticKey({ concepts, legend = true, lead, className, squaresClassName, testId }: ConceptKeyProps) {
  const ladder = concepts.some(t => t.ladder);
  const counts = STATUS_ORDER.map(k => ({ k, n: concepts.filter(t => t.st === k).length }));
  const summary = counts.filter(c => c.n > 0).map(c => `${c.n} ${stLabel(c.k, ladder)}`).join(", ");
  return (
    <div className={cn(r.key, className)} data-testid={testId}>
      {lead}
      <div role="img" aria-label={`Concepts: ${summary}`} className={cn(r.squares, squaresClassName)}>
        {squaresOrder(concepts).map(t => (
          <span key={t.id} className={cn(r.square, "cursor-default")} title={`${t.name} · ${stLabel(t.st, t.ladder)}`} style={{ background: TC[t.st] }} />
        ))}
      </div>
      {legend && (
        <div className={r.legend}>
          {counts.map(({ k, n }) => (
            <span key={k} className={cn(r.chip, "cursor-default active:transform-none")}>
              <StatusDot st={k} size={7} />
              <span>{n} {stLabel(k, ladder)}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/** A square per concept, and the legend (Study: the legend filters the roadmap by status). */
export function ConceptKey(props: ConceptKeyProps) {
  const { concepts, selectedId = null, level = null, onSelect, onLevel } = props;
  if (!onSelect || !onLevel) return <StaticKey {...props} />;
  return (
    <div className={r.key}>
      {/* A group of buttons, not an image: an image's content is one picture
          to assistive tech, so the squares inside it could not be reached
          (axe nested-interactive). The percentage is the figure above, in text. */}
      <div role="group" aria-label="Concepts" className={r.squares}>
        {squaresOrder(concepts).map(t => (
          <Square key={t.id} concept={t} selected={t.id === selectedId} faded={!!level && t.st !== level}
            onToggle={() => onSelect(t.id === selectedId ? null : t.id)} />
        ))}
      </div>
      <div className={r.legend}>
        {STATUS_ORDER.map(k => (
          <LegendChip key={k} status={k} count={concepts.filter(t => t.st === k).length} on={level === k} ladder={concepts.some(t => t.ladder)}
            onToggle={() => onLevel(level === k ? null : k)} />
        ))}
      </div>
    </div>
  );
}
