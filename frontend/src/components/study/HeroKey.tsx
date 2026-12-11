"use client";
/**
 * The readiness key on the green hero (design "Direction A"): a bar with a
 * segment per concept, most mastered first, and under it a legend entry per
 * state that has any.
 *
 * On the green fill a segment says its state by its fill, never by a status
 * colour alone (the app's green, amber and red sit too close to the olive):
 * mastered is the block's own white, learning a paler white, struggling the
 * error tint and not started a dark wash. The bar is one picture (role=img,
 * named "1 mastered, 2 learning, ..."); the legend spells the states out, and
 * each entry filters the concept list by its state (`lvl`, the skill ladder
 * spec's "N proficient" button). The `data-flip` keys let the hub's useFlip
 * crossfade them on a change of exam.
 */
import React from "react";
import { cn } from "@/lib/cn";
import { segmentLabel } from "./heroModel";
import { STATUS_ORDER, squaresOrder, stLabel, type Concept, type Status } from "./studyModel";

const ON_GREEN_FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sidenav-fg";

/** What the key needs of a concept. */
type KeyConcept = Pick<Concept, "id" | "name" | "st" | "m" | "ladder">;

/** A segment's fill on the green, by state. */
const SEGMENT: Record<Status, string> = {
  mastered: "bg-sidenav-fg",
  progress: "bg-sidenav-fg/55",
  review: "bg-err-soft",
  new: "bg-sidenav-wash-strong",
};

/** The bar: a segment per concept, most mastered first. */
export function SegmentBar({ concepts }: { concepts: KeyConcept[] }) {
  return (
    <div role="img" aria-label={segmentLabel(concepts)} data-flip="segments" className="my-0.5 flex gap-1">
      {squaresOrder(concepts).map(t => (
        <span key={t.id} data-level={t.st} className={cn("h-2 flex-1 rounded-full", SEGMENT[t.st])} />
      ))}
    </div>
  );
}

/** One legend entry: the state's mark, how many concepts are in it, and its name. */
function LegendChip({ status, count, on, ladder, onToggle }: { status: Status; count: number; on: boolean; ladder: boolean; onToggle: () => void }) {
  return (
    // Positioned: its count is placed (and crossfaded) inside it.
    <button type="button" aria-pressed={on} title="Highlight these in the concept list" data-flip={`legend:${status}`} onClick={onToggle}
      className={cn("relative inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-full border-0 px-2 font-sans text-sm text-sidenav-fg transition-colors duration-(--dur-fast)",
        ON_GREEN_FOCUS, on ? "bg-sidenav-wash-strong" : "bg-transparent hover:bg-sidenav-wash")}>
      <span aria-hidden="true" className={cn("size-2.5 shrink-0 rounded-full", SEGMENT[status])} />
      <span><span key={count} data-flip={`count:${status}:${count}`} data-flip-how="fade">{count}</span> {stLabel(status, ladder).toLowerCase()}</span>
    </button>
  );
}

/** The legend: an entry per state the concepts are in (and the one being filtered on). */
export function HeroLegend({ concepts, level, onLevel }: {
  concepts: KeyConcept[];
  /** The legend's state filter. */
  level: Status | null;
  onLevel: (level: Status | null) => void;
}) {
  const ladder = concepts.some(t => t.ladder);
  const counts = STATUS_ORDER.map(k => ({ k, n: concepts.filter(t => t.st === k).length }));
  return (
    <div className="-ml-2 flex flex-wrap gap-x-0.5 gap-y-1">
      {counts.filter(c => c.n > 0 || c.k === level).map(({ k, n }) => (
        <LegendChip key={k} status={k} count={n} on={level === k} ladder={ladder} onToggle={() => onLevel(level === k ? null : k)} />
      ))}
    </div>
  );
}
