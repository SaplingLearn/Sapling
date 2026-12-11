"use client";
import React from "react";

import { useIsMobile } from "@/lib/useIsMobile";
import { handoffTarget, useToolArrival } from "@/lib/toolArrival";

import { SkeletonBlock as B } from "../SkeletonBlock";
import { PageHeader } from "../screens/Flashcards";
import fc from "../screens/Flashcards.module.css";
import { StudyShellSkeleton } from "../study/shell";
import { FlashcardsListSkeleton } from "./home/FlashcardsList";
import { ReviewSkeleton } from "./review/ReviewSkeleton";

/**
 * Flashcards before its page has mounted (the route's loading.tsx): the Study
 * list page's frame (study/shell's StudyShellSkeleton: the sidebar as the
 * page will show it) with the header as a placeholder, over the list's own
 * skeleton: what the page itself shows while its data loads, so the two
 * paints match.
 *
 * Handed off from the Study hub to a review (`start=1`), the page opens on
 * its own frame instead, the review on its way (Flashcards' ActivityPage
 * over ReviewSkeleton), so the skeleton is that frame: a list in outline
 * would only be swapped for a different page a moment later.
 */
export function FlashcardsLoading() {
  const [review] = React.useState(() => {
    const target = handoffTarget();
    return target?.pathname === "/flashcards" && target.searchParams.get("start") === "1"
      ? { courseId: target.searchParams.get("course") ?? "" }
      : null;
  });
  if (review) return <ReviewLoading courseId={review.courseId} />;
  return (
    <StudyShellSkeleton>
      <div data-testid="flashcards-skeleton" aria-busy="true" className="@container/main flex min-w-0 flex-1 flex-col gap-5">
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <B className="size-8 rounded-md" />
          <div aria-hidden className="h-serif m-0 text-4xl leading-tight tracking-[-0.01em] text-text">Flashcards</div>
          <B className="h-3 w-24 rounded-xs" />
        </div>
        <FlashcardsListSkeleton />
      </div>
    </StudyShellSkeleton>
  );
}

/** A review on its way: the activity frame's header over the review in outline. */
function ReviewLoading({ courseId }: { courseId: string }) {
  const isMobile = useIsMobile();
  // The hub's hand-off arrives here first (lib/toolArrival.ts).
  const arrival = useToolArrival();
  return (
    <div className={`${arrival.className} ${fc.page}`} style={arrival.style} data-testid="flashcards-arriving-skeleton" aria-busy="true">
      <PageHeader isMobile={isMobile} courseId={courseId} place={null} onBack={() => {}} />
      <ReviewSkeleton />
    </div>
  );
}
