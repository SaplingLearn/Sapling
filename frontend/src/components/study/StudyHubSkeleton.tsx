"use client";

import React from "react";
import { cn } from "@/lib/cn";
import { SkeletonBlock as B } from "../SkeletonBlock";
import { StudyShellSkeleton } from "./shell/StudyShellSkeleton";
import s from "./StudyHub.module.css";

/**
 * The Study hub while its courses and concepts load: the hub's own frame
 * (StudyHub.tsx: the Study frame with the sidebar's outline, shown or hidden
 * as the hub will show it), each part of the main column a few blocks the
 * size of what will land there, so nothing jumps when the data arrives and
 * the "Add a course" empty state is never flashed at a student who simply has
 * not finished loading. Width comes from the container, as the hub's does.
 */
export function StudyHubSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading your study hub" data-testid="study-skeleton" className="h-full">
      <StudyShellSkeleton>
        <div className="@container/main flex min-w-0 flex-1 flex-col gap-3">
          <Hero />
          <div className="grid gap-6 pt-3 @3xl/main:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Tools />
            <Concepts />
          </div>
        </div>
      </StudyShellSkeleton>
    </div>
  );
}

/** The green hero: the olive block it always is, its contents faint. Sized
 *  by the band's own scale and laid out with the Up Next block's classes
 *  (StudyHub.module.css), so the outline is the band's height at every width. */
function Hero() {
  // The shimmer is a gradient image: off, so the wash shows.
  const faint = "bg-none bg-sidenav-wash animate-none";
  return (
    <div className={cn(s.band, "grid gap-y-(--band-pad-y) rounded-lg bg-sidenav-bg px-(--band-pad-x) py-(--band-pad-y) @3xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]")}>
      <div className="flex flex-col justify-center gap-(--band-gap) @3xl/main:pr-(--band-gutter)">
        <div className="flex items-center gap-(--band-gap)">
          <B className={cn(faint, "h-(--band-pct-fs) w-[calc(var(--band-pct-fs)*1.6)] rounded-md")} />
          <div className="flex flex-1 flex-col gap-2">
            <B className={cn(faint, "h-(--band-title-fs) w-4/5 rounded-xs")} />
            <B className={cn(faint, "h-(--band-sub-fs) w-1/2 rounded-xs")} />
          </div>
        </div>
        {/* The squares, then the legend under them (where they wrap to at most widths). */}
        <div className="flex flex-col gap-(--band-gap-sm)">
          <B className={cn(faint, "h-(--band-square) w-4/5 rounded-xs")} />
          <B className={cn(faint, "h-(--band-chip-h) w-1/4 rounded-full")} />
        </div>
      </div>
      <div className="flex min-w-0 flex-col justify-center border-t border-sidenav-fg/20 pt-(--band-pad-y) @3xl/main:border-t-0 @3xl/main:border-l @3xl/main:pt-0 @3xl/main:pl-(--band-gutter)">
        <div className={s.focus}>
          <div className={s.focusBody}>
            <div className={s.focusMain}>
              {/* The kicker's line box (FocusCard.module.css .micro: 1.35). */}
              <B className={cn(faint, "h-[calc(var(--band-small-fs)*1.35)] w-14 rounded-xs")} />
              <div className={s.focusConcept}>
                <B className={cn(faint, "size-(--band-ring) shrink-0 rounded-full")} />
                <div className="flex flex-1 flex-col gap-2">
                  <B className={cn(faint, "h-(--band-title-fs) w-3/5 rounded-xs")} />
                  <B className={cn(faint, "h-(--band-sub-fs) w-2/5 rounded-xs")} />
                </div>
              </div>
            </div>
            <div className={s.focusActions}>
              {Array.from({ length: 3 }, (_, i) => <B key={i} className={cn(faint, "h-(--band-btn-h) w-[calc(var(--band-btn-h)*4)] rounded-sm")} />)}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The concept list: its label, then groups of 34px rows. */
function Concepts() {
  return (
    <div className="flex min-w-0 flex-col gap-4 px-1 pt-1">
      <B className="h-5 w-28 rounded-xs" />
      {[2, 3].map((rows, g) => (
        <div key={g} className="flex flex-col gap-1.5">
          <B className="h-3.5 w-1/2 rounded-xs" />
          <B className="h-1 w-full rounded-full" />
          {Array.from({ length: rows }, (_, i) => <B key={i} className="h-8.5 w-full rounded-md" />)}
        </div>
      ))}
    </div>
  );
}

/** The study tools: Quiz, Flashcards and Review in a row, the guide's under them. */
function Tools() {
  return (
    <div className="@container/tools flex min-w-0 flex-col gap-3">
      <div className="grid gap-3 @lg/tools:grid-cols-2 @3xl/tools:grid-cols-3">
        <B className="h-24 rounded-lg" />
        <B className="h-24 rounded-lg" />
        <B className="h-24 rounded-lg" />
      </div>
      <B className="h-32 rounded-lg" />
    </div>
  );
}
