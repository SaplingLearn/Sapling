"use client";
// The course page's Concepts section (board 1's right column): the Study
// roadmap's own column and tiles (study/RoadmapParts.tsx, hubModel's
// `roadmapColumns`), one column wide and never long: at most five tiles, the
// course's concepts studied most recently, with no head of their own (no
// "Studied lately", no count: owner, 2026-12-05). It is about the course, never the plan (owner, 2026-12-05: the
// plan card says what the plan needs). One way on: "All N concepts" in the
// head opens the Study page on this course (the dashboard's map while
// `hide_study` hides Study). A tile starts a session on its concept. Until a
// concept of the course has been studied (owner, 2026-12-06) there is nothing
// recent: the section is not there at all, and Course files moves up.
import React from "react";
import { useFlag } from "@/context/FlagsContext";
import { RoadmapTileFace } from "@/components/study/RoadmapParts";
import rm from "@/components/study/Roadmap.module.css";
import s from "@/components/study/StudyHub.module.css";
import type { Concept } from "@/components/study/studyModel";
import { cn } from "@/lib/cn";
import { LoadFailed } from "../../tutor/TutorPages";
import { COURSE_PAGE_COPY } from "./coursePlanCopy";
import { Icon } from "@/components/Icon";
import { CourseSection } from "./Section";
import { SectionAction } from "../../tutor/SectionAction";

/** Where the concepts link goes while Study is hidden: the dashboard's graph. */
export const MAP_HREF = "/dashboard";

/** The map's icon: the tree (the icon a study guide's concept map wears). */
const MAP_ICON = "tree";

/** Tiles the column shows; the rest are on the Study page. */
export const CONCEPT_CAP = 5;

/** The tiles to show: the concepts studied most recently (never-studied
 *  ones after, in course order). */
export function shownConcepts(concepts: readonly Concept[]): Concept[] {
  const when = (c: Concept) => (c.lastStudied ? Date.parse(c.lastStudied) || 0 : 0);
  return concepts
    .map((c, i) => ({ c, i }))
    .sort((a, b) => when(b.c) - when(a.c) || a.i - b.i)
    .slice(0, CONCEPT_CAP)
    .map(({ c }) => c);
}

/** Whether the student has studied the concept: it has a level above Not
 *  started (a graded answer of its own on the ladder). A date alone is not
 *  enough: a concept the map dated with no graded answer still reads "Not
 *  started", and five of those are nothing recent. */
export function studied(c: Pick<Concept, "st">): boolean {
  return c.st !== "new";
}

/** Whether the section is there: a concept studied, or a failed read to retry. */
export function conceptsShown(concepts: readonly Concept[], onRetry?: (() => void) | null): boolean {
  return !!onRetry || concepts.some(studied);
}

/** "All N concepts": the Study page on this course, or the map while Study is hidden. */
function useAllHref(courseId: string): { study: boolean; href: string; label: (n: number) => string } {
  const study = useFlag("hide_study") !== "on";
  return study
    ? { study, href: `/study?course=${encodeURIComponent(courseId)}`, label: COURSE_PAGE_COPY.allInStudy }
    : { study, href: MAP_HREF, label: COURSE_PAGE_COPY.allOnMap };
}

function Tile({ concept, onLearn }: { concept: Concept; onLearn: () => void }) {
  return (
    <button type="button" onClick={onLearn} data-testid={`chat-course-ready-${concept.id}`}
      className={cn(s.tile, rm.tileBox,
        "w-full border-0 text-left font-sans text-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent")}>
      <RoadmapTileFace concept={concept} />
    </button>
  );
}

function Column({ concepts, testId, onLearn }: {
  concepts: readonly Concept[];
  testId: string;
  onLearn: (c: Concept) => void;
}) {
  return (
    <div className={rm.column} data-testid={testId}>
      {concepts.map((t) => <Tile key={t.id} concept={t} onLearn={() => onLearn(t)} />)}
    </div>
  );
}

export function CourseConcepts({ courseId, concepts, onLearn, onRetry }: {
  courseId: string;
  /** The course's concepts, as the Study hub reads them (`conceptsForCourse`). */
  concepts: Concept[];
  onLearn: (concept: { id: string; name: string }) => void;
  /** The concepts did not load: Try again. */
  onRetry?: (() => void) | null;
}) {
  const all = useAllHref(courseId);
  const learn = (c: Concept) => onLearn({ id: c.id, name: c.name });
  const shown = shownConcepts(concepts);

  if (!conceptsShown(concepts, onRetry)) return null;
  return (
    <CourseSection label={COURSE_PAGE_COPY.concepts} labelId="chat-course-where"
      action={concepts.length > 0 && <SectionAction icon={<Icon name={all.study ? "study" : MAP_ICON} />} label={all.label(concepts.length)} href={all.href} testId="chat-course-all-concepts" />}>
      {onRetry
        ? <LoadFailed testId="chat-course-concepts-error" what="your concepts" onRetry={onRetry} />
        : <Column concepts={shown} testId="chat-course-concepts" onLearn={learn} />}
    </CourseSection>
  );
}
