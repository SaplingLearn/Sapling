import React from "react";

import { FullHeightScreen } from "@/components/FullHeightScreen";
import { SkeletonBlock as B } from "@/components/SkeletonBlock";
import { TopBar } from "@/components/TopBar";
import { BackLink } from "@/components/BackLink";
import s from "./CourseSkeleton.module.css";

/**
 * One course's gradebook while it loads (Course.tsx), section for section:
 * the masthead (code, course name, letter and percent), the Composition
 * section (its header, the letter ticks over the 46px bar, the category
 * labels under their slots, the legend), the Predict My Grade row, and the
 * Assignments list (its header and buttons, the category chips, then each
 * category's dot heading over its ruled list of rows). `segmentCount` is the
 * course's category count when it is known from the landing's summary.
 */
export function CoursePageSkeleton({ segmentCount = 4 }: { segmentCount?: number }) {
  const segments = Math.max(1, segmentCount);
  return (
    <div
      role="status"
      aria-busy="true"
      aria-label="Loading this course"
      data-testid="gradebook-course-skeleton"
      className={s.root}
    >
      <div className={s.masthead}>
        <div className={s.titleCol}>
          <B className={s.code} />
          <B className={s.name} />
        </div>
        <div className={s.grade}>
          <B className={s.letter} />
          <B className={s.percent} />
        </div>
      </div>

      <section className={s.composition}>
        <div className={s.sectionHead}>
          <B className={s.label} />
          <B className={s.edit} />
        </div>
        <div className={s.ticks}>
          {Array.from({ length: 4 }, (_, i) => (
            <B key={i} className={s.tick} />
          ))}
        </div>
        <B className={s.bar} />
        <div className={s.slots}>
          {Array.from({ length: segments }, (_, i) => (
            <div key={i} className={s.slot}>
              <B className={s.slotName} />
              <B className={s.slotWeight} />
            </div>
          ))}
        </div>
        <div className={s.legend}>
          {Array.from({ length: 3 }, (_, i) => (
            <B key={i} className={s.legendItem} />
          ))}
        </div>
      </section>

      <div className={s.predictor}>
        <B className={s.caret} />
        <B className={s.predictLabel} />
        <B className={s.predictNote} />
      </div>

      <section>
        <div className={s.listHead}>
          <B className={s.listTitle} />
          <div className={s.listActions}>
            <B className={s.listBtn} />
            <B className={s.listBtnPrimary} />
          </div>
        </div>
        <div className={s.chips}>
          {Array.from({ length: Math.min(segments, 5) }, (_, i) => (
            <B key={i} className={s.chip} />
          ))}
        </div>
        <div className={s.groups}>
          {Array.from({ length: 2 }, (_, g) => (
            <div key={g}>
              <div className={s.groupHead}>
                <B className={s.dot} />
                <B className={s.groupTitle} />
                <B className={s.groupCount} />
              </div>
              <div className={s.rows}>
                {Array.from({ length: 3 }, (_, r) => (
                  <div key={r} className={s.row}>
                    <div className={s.rowText}>
                      <B className={s.rowTitle} />
                      <B className={s.rowMeta} />
                    </div>
                    <B className={s.score} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/**
 * The course page before the student is known (Course.tsx) and before the
 * page has mounted (the route's loading.tsx): the TopBar's course code, name
 * and way back to Grades, then the page's centred column with the skeleton.
 */
export function GradebookCourseLoading() {
  return (
    <FullHeightScreen>
      <TopBar breadcrumb={<B className={s.crumb} />} title={<B className={s.title} />} actions={<BackLink href="/gradebook" label="Grades" />} />
      <main className={s.main}>
        <div className={s.column}>
          <CoursePageSkeleton />
        </div>
      </main>
    </FullHeightScreen>
  );
}
