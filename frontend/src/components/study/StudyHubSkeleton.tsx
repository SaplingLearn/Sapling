"use client";

import React from "react";
import { cn } from "@/lib/cn";
import { SkeletonBlock as B } from "../SkeletonBlock";
import { StudyShellSkeleton } from "./shell/StudyShellSkeleton";

/**
 * The Study hub while its courses and concepts load: the hub's own frame
 * (StudyHub.tsx: the Study frame with the sidebar's outline, shown or hidden
 * as the hub will show it) and the main column laid out as design "Direction
 * A" lays it out (the split hero, Pick up, the concept column with its bar
 * beside the tool cards and their bar), each part a few blocks the size of
 * what will land there, so nothing jumps when the data arrives and the "Add a
 * course" empty state is never flashed at a student who simply has not
 * finished loading. Width comes from the container, as the hub's does.
 */
export function StudyHubSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading your study hub" data-testid="study-skeleton" className="h-full">
      <StudyShellSkeleton>
        <div className="@container/main flex min-w-0 flex-1 flex-col gap-6">
          <Hero />
          <PickUp />
          {/* StudyHub.tsx's split: from 340px and 320px, sharing the rest 1 : 1.15. */}
          <div className="flex flex-col gap-8 @3xl/main:flex-row">
            <Concepts />
            <Tools />
          </div>
        </div>
      </StudyShellSkeleton>
    </div>
  );
}

/** The shimmer is a gradient image: off on the olive, so the wash shows. */
const FAINT = "bg-none bg-sidenav-wash animate-none";

/** The green hero: the olive block it always is, its two halves faint. */
function Hero() {
  return (
    <div className="grid rounded-lg bg-sidenav-bg @3xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1.25fr)]">
      <div className="flex flex-col gap-2.5 px-6 py-5">
        <B className={cn(FAINT, "h-4 w-2/5 rounded-xs")} />
        <B className={cn(FAINT, "h-7 w-3/5 rounded-xs")} />
        <B className={cn(FAINT, "h-2 w-full rounded-full")} />
        <B className={cn(FAINT, "h-4 w-4/5 rounded-xs")} />
      </div>
      <div className="flex flex-col gap-2.5 border-t border-sidenav-fg/30 px-6 py-5 @3xl/main:border-t-0 @3xl/main:border-l">
        <B className={cn(FAINT, "h-4 w-1/4 rounded-xs")} />
        <B className={cn(FAINT, "h-7 w-3/5 rounded-xs")} />
        <B className={cn(FAINT, "h-4 w-4/5 rounded-xs")} />
        <B className={cn(FAINT, "h-10 w-24 rounded-sm")} />
      </div>
    </div>
  );
}

/** Pick up where you left off: its label, then the link cards. */
function PickUp() {
  return (
    <div className="flex flex-col gap-2">
      <B className="h-4 w-44 rounded-xs" />
      <div className="grid grid-cols-1 gap-3 @3xl/main:grid-cols-3">
        {Array.from({ length: 3 }, (_, i) => <B key={i} className="h-14 rounded-md" />)}
      </div>
    </div>
  );
}

/** The concept list: its label, groups of 36px rows, then the selected-concept bar. */
function Concepts() {
  return (
    <div className="flex min-w-0 flex-col gap-4 px-1 @3xl/main:grow @3xl/main:basis-85">
      <B className="h-4 w-28 rounded-xs" />
      {[2, 3].map((rows, g) => (
        <div key={g} className="flex flex-col gap-1.5">
          <B className="h-3.5 w-1/2 rounded-xs" />
          <B className="h-1 w-full rounded-full" />
          {Array.from({ length: rows }, (_, i) => <B key={i} className="h-9 w-full rounded-md" />)}
        </div>
      ))}
      <B className="h-16 w-full rounded-lg" />
    </div>
  );
}

/** The tool cards, two by two (each about a card's natural 160px), then the bar. */
function Tools() {
  return (
    <div className="@container/tools flex min-w-0 flex-col gap-3 pt-1 @3xl/main:grow-[1.15] @3xl/main:basis-80">
      <B className="h-4 w-36 rounded-xs" />
      <div className="grid grid-cols-1 gap-3 @xs/tools:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => <B key={i} className="h-40 rounded-lg" />)}
      </div>
      <B className="h-32 rounded-lg" />
    </div>
  );
}
