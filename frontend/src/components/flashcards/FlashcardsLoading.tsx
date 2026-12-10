import React from "react";

import { SkeletonBlock as B } from "../SkeletonBlock";
import { StudyShellSkeleton } from "../study/shell";
import { FlashcardsListSkeleton } from "./home/FlashcardsList";

/**
 * Flashcards before its page has mounted (the route's loading.tsx): the Study
 * list page's frame (study/shell's StudyShellSkeleton: the sidebar as the
 * page will show it) with the header as a placeholder, over the list's own skeleton: what the page itself shows
 * while its data loads, so the two paints match.
 */
export function FlashcardsLoading() {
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
