"use client";
/**
 * The hub's green block: how ready the student is, and what to do next, as
 * one thing. Left: the readiness figure, what it speaks for, the date and
 * concept count, this week's trend and a square per concept (./HeroKey.tsx).
 * Right, past a hairline: the Up Next concept and the ways straight into it
 * (./FocusCard.tsx, passed in as `children`). It merged the readiness band
 * and the Up Next block, which sat side by side as two things.
 *
 * It follows the selected exam: the figure, trend, squares and legend counts
 * are over the concepts the outline puts on that exam, or over the whole
 * course (with a note that the exam has nothing linked) when it puts none.
 *
 * A change of exam does not replace the block: each part goes from its old
 * value to its new one, with the rest of the hub (./hubMotion.ts). The figure
 * counts; the `data-flip` parts are moved and crossfaded by useFlip (a key
 * that carries the text means "crossfade when the text changes", and is the
 * element's React key too, as useFlip asks). For that the block is positioned
 * and its row packed to the top (`content-start`), and nothing positioned sits
 * between it and its two halves.
 *
 * Every word on it is --sidenav-fg on --sidenav-bg (4.85:1; spec §13 A135):
 * hierarchy is size and weight, never a paler tint. Every size on it is one of
 * the band's (StudyHub.module.css `.band`), which scale together with the
 * main column: the reference's at a 1440 window, smaller on a laptop, up to
 * 1.25x on a wide desktop.
 */
import React from "react";
import { cn } from "@/lib/cn";
import { HeroKey } from "./HeroKey";
import s from "./StudyHub.module.css";
import type { Concept, Status } from "./studyModel";
import { useCountTo } from "./useCountTo";
import { useFlip } from "./useFlip";

const FADE = { "data-flip-how": "fade" } as const;

function Trend({ points }: { points: number }) {
  if (points === 0) return null;
  return (
    <span key={points} data-flip={`trend:${points}`} {...FADE} className="inline-flex h-(--band-chip-h) shrink-0 items-center rounded-full bg-sidenav-wash px-(--band-gap-sm) text-(length:--band-chip-fs) font-semibold whitespace-nowrap">
      {points > 0 ? "+" : "−"}{Math.abs(points)}% this week
    </span>
  );
}

export interface ReadinessHeroProps {
  /** Changes with the selected exam: what the block's parts are tweened on. */
  scopeKey: string;
  /** "Ready for <exam>" ("<exam> coverage" once it is past), or "<course> Mastery". */
  label: string;
  /** The exam's date and the concept count (hubModel's `readinessMeta`). */
  meta: string | null;
  /** Says the selected exam has nothing linked, when the figure is the course's for that reason. */
  note: string | null;
  /** The concepts the figure is over. With none there is nothing to measure,
   *  and the block says so ("–") rather than "0%", which reads as a score. */
  concepts: Concept[];
  /** Mean mastery, and the percentage points gained (or lost) this week. */
  ready: { pct: number; trend: number };
  /** The clicked concept, if any. */
  selectedId: string | null;
  /** The legend's state filter. */
  level: Status | null;
  onSelect: (conceptId: string | null) => void;
  onLevel: (level: Status | null) => void;
  /** The Up Next half. */
  children: React.ReactNode;
}

function Figure({ label, meta, note, concepts, ready, selectedId, level, onSelect, onLevel }: Omit<ReadinessHeroProps, "scopeKey" | "children">) {
  const measured = concepts.length > 0;
  const pct = useCountTo(ready.pct);
  return (
    // Centred against the Up Next half. Nothing here changes height with the
    // selected concept, so centring never makes the figure jump.
    <div data-flip="band" className="relative flex min-w-0 flex-col justify-center gap-(--band-gap) @3xl/main:pr-(--band-gutter)">
      <div className="flex items-center gap-(--band-gap)">
        <span data-testid="readiness-pct" data-flip="pct" className="font-sans text-(length:--band-pct-fs) leading-none font-semibold tracking-[-0.03em] tabular-nums">
          {measured ? `${pct}%` : "–"}
        </span>
        <div className="flex min-w-0 flex-col items-start gap-(--band-square-gap)">
          <h2 key={label} data-flip={`label:${label}`} {...FADE} className="m-0 font-sans text-(length:--band-title-fs) leading-[1.2] font-semibold tracking-[-0.01em] text-sidenav-fg">{label}</h2>
          {meta && <span key={meta} data-testid="readiness-meta" data-flip={`meta:${meta}`} {...FADE} className="text-(length:--band-sub-fs) leading-[1.3]">{meta}</span>}
          {measured && note && <span key={note} data-testid="readiness-unlinked-note" data-flip={`note:${note}`} {...FADE} className="text-(length:--band-sub-fs) leading-[1.3]">{note}</span>}
          <Trend points={ready.trend} />
        </div>
      </div>
      {measured && <HeroKey concepts={concepts} selectedId={selectedId} level={level} onSelect={onSelect} onLevel={onLevel} />}
    </div>
  );
}

export function ReadinessHero({ scopeKey, children, ...figure }: ReadinessHeroProps) {
  const root = React.useRef<HTMLElement | null>(null);
  useFlip(root, scopeKey);
  return (
    <section ref={root} aria-label="Readiness and what is next"
      className={cn(s.band, s.paneEnter, "relative grid content-start gap-y-(--band-pad-y) rounded-lg bg-sidenav-bg px-(--band-pad-x) py-(--band-pad-y) text-sidenav-fg",
        "@3xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]")}>
      <Figure {...figure} />
      {/* Not positioned: the Up Next block inside is placed against the section (useFlip). */}
      <div className="flex min-w-0 flex-col justify-center border-t border-sidenav-fg/20 pt-(--band-pad-y) @3xl/main:border-t-0 @3xl/main:border-l @3xl/main:pt-0 @3xl/main:pl-(--band-gutter)">
        {children}
      </div>
    </section>
  );
}
