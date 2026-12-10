"use client";

import React from "react";
import { cn } from "@/lib/cn";
import { SkeletonBlock as B } from "../SkeletonBlock";
import hub from "./StudyHub.module.css";

/**
 * The Study hub while its courses and concepts load: the hub's own frame
 * (StudyHub.tsx: the sidebar beside the main column on a wide container,
 * above it on a narrow one), each part a few blocks the size of what will
 * land there, so nothing jumps when the data arrives and the "Add a course"
 * empty state is never flashed at a student who simply has not finished
 * loading. Width comes from the container, as the hub's does.
 */
export function StudyHubSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading your study hub" data-testid="study-skeleton"
      className={cn(hub.page, "@container/hub min-h-full")}>
      <div className={cn(hub.hubType, "flex flex-col gap-6 px-5 pt-2 pb-4 @3xl/hub:px-8 @3xl/hub:pt-4.5 @3xl/hub:pb-6 @4xl/hub:flex-row @4xl/hub:gap-8")}>
        <Sidebar />
        <div className="@container/main flex min-w-0 flex-1 flex-col gap-3 @4xl/hub:pt-1.5">
          <Hero />
          <div className="grid gap-6 pt-3 @3xl/main:grid-cols-[minmax(0,1fr)_minmax(0,2fr)]">
            <Concepts />
            <Tools />
          </div>
        </div>
      </div>
    </div>
  );
}

/** A row of the sidebar: a title over a date, and a figure. */
function SideRow() {
  return (
    <div className="flex items-center gap-2.5 px-2.5 py-1.5">
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <B className="h-3 w-3/5 rounded-xs" />
        <B className="h-2.5 w-2/5 rounded-xs" />
      </div>
      <B className="h-3 w-6 rounded-xs" />
    </div>
  );
}

/** The title (drawn, not faked: it never changes), the course picker, the
 *  rows, "Add an exam or quiz" and the daily goal (StudySidebar). */
function Sidebar() {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 @4xl/hub:w-62 @4xl/hub:shrink-0 @4xl/hub:border-r @4xl/hub:border-border @4xl/hub:pt-1.5 @4xl/hub:pr-6">
      <div aria-hidden className="h-serif m-0 mb-3 text-5xl tracking-[-0.02em] text-text @4xl/hub:text-6xl">Study</div>
      <B className="mb-3.5 h-9 w-full rounded-sm" />
      <SideRow />
      <B className="mx-2.5 mt-3.5 mb-1 h-3 w-12 rounded-xs" />
      <SideRow />
      <SideRow />
      <B className="mt-3 h-8 w-full rounded-md" />
      <div className="mt-3.5 border-t border-border px-2.5 pt-3.5 @4xl/hub:mt-auto">
        <B className="h-3 w-full rounded-xs" />
        <B className="mt-2 h-1.5 w-full rounded-full" />
      </div>
    </div>
  );
}

/** The green hero: the olive block it always is, its contents faint. */
function Hero() {
  // The shimmer is a gradient image: off, so the wash shows.
  const faint = "bg-none bg-sidenav-wash animate-none";
  return (
    <div className="grid gap-y-4.5 rounded-lg bg-sidenav-bg px-5 py-4.5 @3xl/main:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
      <div className="flex flex-col justify-center gap-3.5 @3xl/main:pr-6">
        <div className="flex items-center gap-3.5">
          <B className={cn(faint, "h-14 w-24 rounded-md")} />
          <div className="flex flex-1 flex-col gap-2">
            <B className={cn(faint, "h-5 w-4/5 rounded-xs")} />
            <B className={cn(faint, "h-3 w-1/2 rounded-xs")} />
          </div>
        </div>
        <B className={cn(faint, "h-3.5 w-3/5 rounded-xs")} />
      </div>
      <div className="flex flex-col justify-center gap-2.5 border-t border-sidenav-fg/20 pt-4.5 @3xl/main:border-t-0 @3xl/main:border-l @3xl/main:pt-0 @3xl/main:pl-6">
        <B className={cn(faint, "h-3 w-14 rounded-xs")} />
        <div className="flex items-center gap-3">
          <B className={cn(faint, "size-11 rounded-full")} />
          <div className="flex flex-1 flex-col gap-2">
            <B className={cn(faint, "h-4.5 w-3/5 rounded-xs")} />
            <B className={cn(faint, "h-3 w-2/5 rounded-xs")} />
          </div>
        </div>
        <div className="flex gap-2">
          {Array.from({ length: 3 }, (_, i) => <B key={i} className={cn(faint, "h-8.5 w-28 rounded-sm")} />)}
        </div>
      </div>
    </div>
  );
}

/** The concept list: its label, then groups of 34px rows. */
function Concepts() {
  return (
    <div className="flex min-w-0 flex-col gap-4 px-1 pt-1">
      <B className="h-3 w-20 rounded-xs" />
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

/** The study tools: two boxes side by side, the guide's under them. */
function Tools() {
  return (
    <div className="@container/tools flex min-w-0 flex-col gap-3">
      <div className="grid gap-3 @lg/tools:grid-cols-2">
        <B className="h-24 rounded-lg" />
        <B className="h-24 rounded-lg" />
      </div>
      <B className="h-32 rounded-lg" />
    </div>
  );
}
