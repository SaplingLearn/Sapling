"use client";

import { AIDisclaimerChip } from "@/components/chat/AIDisclaimerChip";
import { BackLink } from "@/components/BackLink";
import { SkeletonBlock as B } from "@/components/SkeletonBlock";
import { TopBar } from "@/components/TopBar";
import { studyHref } from "@/lib/toolHrefs";

import { GuidesSkeleton } from "./GuidesStates";
import s from "./home.module.css";
import k from "./GuidesHomeSkeleton.module.css";

/** The toolbar while the page loads: search, sort, Saved, New study guide,
 *  at the toolbar's own sizes (the search box is its real, empty frame). */
export function GuidesToolbarSkeleton() {
  return (
    <div className={s.toolbar} aria-hidden>
      <div className={s.search}>
        <B className={k.searchText} />
      </div>
      <B className={k.sort} />
      <B className={k.saved} />
      <B className={k.newGuide} />
    </div>
  );
}

/**
 * The Study Guides home before its screen has loaded (the route's
 * loading.tsx and its Suspense fallback): the real TopBar, then the toolbar
 * and the grid in outline, in the page's own frame (home.module.css), so the
 * screen lands on the same edges.
 */
export function GuidesHomeSkeleton() {
  return (
    <div className={s.page}>
      <TopBar
        title="Study Guides"
        actions={<><AIDisclaimerChip /><BackLink href={studyHref()} label="Study" /></>}
      />
      <div className={s.home} role="status" aria-busy="true" aria-label="Loading Study Guides" data-testid="guides-home-skeleton">
        <GuidesToolbarSkeleton />
        <GuidesSkeleton />
      </div>
    </div>
  );
}
