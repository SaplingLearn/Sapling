"use client";

import { cn } from "@/lib/cn";

import { SkeletonBlock as B } from "@/components/SkeletonBlock";

import hub from "../../study/StudyHub.module.css";
import { GuidesSkeleton } from "./GuidesStates";

/** The Study sidebar in outline: the title (drawn: it never changes), the
 *  course picker, a few rows and the daily goal. */
function Sidebar() {
  return (
    <div className="flex min-w-0 flex-col gap-2 @4xl/hub:w-62 @4xl/hub:shrink-0 @4xl/hub:border-r @4xl/hub:border-border @4xl/hub:pt-1.5 @4xl/hub:pr-6">
      <div aria-hidden className="h-serif m-0 mb-3 text-5xl tracking-[-0.02em] text-text @4xl/hub:text-6xl">Study</div>
      <B className="mb-1.5 h-9 w-full rounded-sm" />
      <B className="h-11 w-full rounded-md" />
      {Array.from({ length: 3 }, (_, i) => <B key={i} className="mx-2.5 h-7 rounded-xs" />)}
    </div>
  );
}

/** The green block, its contents faint, split as the real one is. */
function Next() {
  // The shimmer is a gradient image: off, so the wash shows.
  const faint = "bg-none bg-sidenav-wash animate-none";
  return (
    <div className="grid gap-4.5 rounded-lg bg-sidenav-bg px-5 py-5 @4xl/main:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @4xl/main:gap-x-6">
      <div className="flex flex-col gap-3">
        <B className={cn(faint, "h-9 w-48 rounded-sm")} />
        <B className={cn(faint, "h-7 w-3/4 rounded-xs")} />
        <B className={cn(faint, "h-3.5 w-full rounded-xs")} />
        <div className="flex gap-2 pt-2">
          <B className={cn(faint, "h-8.5 w-28 rounded-md")} />
          <B className={cn(faint, "h-8.5 w-40 rounded-md")} />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <B className={cn(faint, "h-3 w-28 rounded-xs")} />
        {Array.from({ length: 3 }, (_, i) => <B key={i} className={cn(faint, "h-8.5 w-full rounded-md")} />)}
      </div>
    </div>
  );
}

/**
 * The Study guides page before its screen has loaded (the route's
 * loading.tsx and its Suspense fallback): the Study shell's frame with the
 * sidebar, the header (its title drawn), the green block and a row of cards
 * in outline, so the page lands on the same edges.
 */
export function GuidesHomeSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label="Loading Study guides" data-testid="guides-home-skeleton"
      className={cn(hub.page, "@container/hub min-h-full")}>
      <div className={cn(hub.hubType, "flex flex-col gap-6 px-5 pt-2 pb-4 @3xl/hub:px-8 @3xl/hub:pt-4.5 @3xl/hub:pb-6 @4xl/hub:flex-row @4xl/hub:gap-8")}>
        <Sidebar />
        <div className="@container/main flex min-w-0 flex-1 flex-col gap-5 @4xl/hub:pt-1.5">
          <div className="flex items-center gap-3 border-b border-border pb-4">
            <B className="size-8 rounded-md" />
            <div aria-hidden className="h-serif m-0 text-4xl leading-tight tracking-[-0.01em] text-text">Study guides</div>
          </div>
          <Next />
          <div className="flex flex-col gap-3 border-t border-border pt-4">
            <div className="flex min-h-9 items-center justify-between">
              <B className="h-3 w-20 rounded-xs" />
              <B className="h-9 w-60 rounded-md" />
            </div>
            <GuidesSkeleton />
          </div>
        </div>
      </div>
    </div>
  );
}
