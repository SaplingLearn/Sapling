import React from "react";

import { SkeletonBlock as B } from "../SkeletonBlock";
import fc from "../screens/Flashcards.module.css";
import { FlashcardsHomeSkeleton } from "./home/FlashcardsHome";
import s from "./FlashcardsLoading.module.css";

/**
 * Flashcards before its page has mounted (the route's loading.tsx): the
 * page's frame and header (Flashcards.tsx `PageHeader`) with the course
 * field and the actions as placeholders, over the home's own skeleton —
 * what the page itself shows while its data loads, so the two paints match.
 * The title's phone size is a media query here (the page picks it with
 * `useIsMobile`).
 */
export function FlashcardsLoading() {
  return (
    <div className={fc.page} data-testid="flashcards-skeleton">
      <header className={fc.head}>
        <h1 className={`h-serif ${fc.title} ${s.title}`}>Flashcards</h1>
        <B className={s.picker} />
        <div className={fc.actions}>
          <B className={s.chip} />
          <B className={s.action} />
          <B className={s.back} />
        </div>
      </header>
      <FlashcardsHomeSkeleton />
    </div>
  );
}
