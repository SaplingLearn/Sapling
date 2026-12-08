import React from "react";

import { FullHeightScreen } from "@/components/FullHeightScreen";
import { SkeletonBlock as B } from "@/components/SkeletonBlock";
import { TopBar } from "@/components/TopBar";
import s from "./LandingSkeleton.module.css";

/** The semester toggle (SemesterChips) before the terms arrive. */
export function SemesterChipsSkeleton() {
  return (
    <div className={s.chipsRow}>
      <B className={s.chips} />
    </div>
  );
}

/** Six course cards in the grid's three columns (CourseCard's 244px height). */
export function CourseGridSkeleton() {
  return (
    <div className={s.grid} aria-hidden="true" data-testid="gradebook-grid-skeleton">
      {Array.from({ length: 6 }, (_, i) => (
        <B key={i} className={s.card} />
      ))}
    </div>
  );
}

/**
 * The Grades landing before the student is known (Landing.tsx) and before
 * its page has mounted (the route's loading.tsx): the TopBar with its Upload
 * syllabus action, the semester toggle and Transcript, then the card grid —
 * the frame Landing.tsx draws, placeholders where its data goes.
 */
export function GradebookLandingLoading() {
  return (
    <FullHeightScreen>
      <TopBar title="Grades" actions={<B className={s.upload} />} />
      <main className={s.main} role="status" aria-busy="true" aria-label="Loading your grades" data-testid="gradebook-skeleton">
        <div className={s.head}>
          <SemesterChipsSkeleton />
          <B className={s.transcript} />
        </div>
        <CourseGridSkeleton />
      </main>
    </FullHeightScreen>
  );
}
