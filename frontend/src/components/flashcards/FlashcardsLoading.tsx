import React from "react";

import { cn } from "@/lib/cn";
import { SkeletonBlock as B } from "../SkeletonBlock";
import hub from "../study/StudyHub.module.css";
import { FlashcardsListSkeleton } from "./home/FlashcardsList";

/**
 * Flashcards before its page has mounted (the route's loading.tsx): the Study
 * list page's frame (study/shell: the sidebar beside the main column on a wide
 * container, above it on a narrow one) with the sidebar and the header as
 * placeholders, over the list's own skeleton: what the page itself shows
 * while its data loads, so the two paints match.
 */
export function FlashcardsLoading() {
  return (
    <div data-testid="flashcards-skeleton" aria-busy="true" className={cn(hub.page, "@container/hub min-h-full")}>
      <div className={cn(hub.hubType, "flex flex-col gap-6 px-5 pt-2 pb-4 @3xl/hub:px-8 @3xl/hub:pt-4.5 @3xl/hub:pb-6 @4xl/hub:flex-row @4xl/hub:gap-8")}>
        <div className="flex min-w-0 flex-col gap-2 @4xl/hub:w-62 @4xl/hub:shrink-0 @4xl/hub:border-r @4xl/hub:border-border @4xl/hub:pt-1.5 @4xl/hub:pr-6">
          <div aria-hidden className="h-serif m-0 mb-3 text-5xl tracking-[-0.02em] text-text @4xl/hub:text-6xl">Study</div>
          <B className="mb-1.5 h-9 w-full rounded-sm" />
          <B className="h-12 w-full rounded-md" />
          <B className="mx-2.5 mt-3 h-3 w-12 rounded-xs" />
          <B className="mx-2.5 h-8 rounded-xs" />
          <B className="mx-2.5 h-8 rounded-xs" />
        </div>
        <div className="@container/main flex min-w-0 flex-1 flex-col gap-5 @4xl/hub:pt-1.5">
          <div className="flex items-center gap-3 border-b border-border pb-4">
            <B className="size-8 rounded-md" />
            <div aria-hidden className="h-serif m-0 text-4xl leading-tight tracking-[-0.01em] text-text">Flashcards</div>
            <B className="h-3 w-24 rounded-xs" />
          </div>
          <FlashcardsListSkeleton />
        </div>
      </div>
    </div>
  );
}
