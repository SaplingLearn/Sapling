"use client";
/**
 * Study guides (/study/guide): the Study list page for guides, inside the
 * Study shell (the sidebar, a back chevron to the Study page for the course,
 * the title and "<course> · <n> guides").
 *
 *   1. The green block: the guide to make next and the concepts it would
 *      start with (./GuidesNext.tsx).
 *   2. "Your guides": this course's guides as cards, and a dashed "New study
 *      guide" tile; search, sort and Saved on the right (./GuidesLists.tsx).
 *   3. "Other courses": the student's guides in the other courses.
 *
 * The course is the URL's `?course=` (`useListShell`); with none, the
 * student's first course this term. A card opens its guide in the reader
 * (/study/guide/<id>), which also writes a guide the New study guide dialog
 * has just created. The entry params (`?saved=1`, `?course=&assignment=`,
 * `?semester=`) are ./useGuidesView.ts's. The route wraps this page in
 * Suspense for `useSearchParams`.
 */
import React from "react";
import { useRouter } from "next/navigation";

import type { EnrolledCourse } from "@/lib/api";
import { plural } from "@/lib/plural";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { studyGuideReaderHref } from "@/lib/toolHrefs";
import { courseInTerm } from "@/lib/useActiveSemester";

import { assessmentsForCourse } from "../../study/hubModel";
import { StudyListShell, useListShell, type ListShell } from "../../study/shell";
import { useStudyDates } from "../../study/useStudyData";
import { guideOffer } from "./guideOfferModel";
import { GuidesLists } from "./GuidesLists";
import { savedGuides, searchGuides, sortGuides } from "./guidesModel";
import { GuidesNext } from "./GuidesNext";
import { NewGuideModal } from "./NewGuideModal";
import { useEnrolled, useGuides, type EnrolledState, type GuidesState } from "./useGuides";
import { useGuidesView, type GuidesView } from "./useGuidesView";

/** The green block's offer, once the guides are in (it says which exam has none). */
function useOffer(shell: ListShell, list: GuidesState) {
  const { userId, course, semester, topics, today } = shell;
  const cid = course?.course_id ?? "";
  const dates = useStudyDates(userId);
  // Which concepts each exam covers: the course outline's links, read (not
  // refreshed: that is the Study page's) through the read cache.
  const outline = useRead(userId && cid ? reads.topicChecklist(userId, cid, semester) : null);
  const links = outline.data?.assessment_concepts;
  return React.useMemo(() => {
    if (!cid || list.loading || list.failed) return null;
    const dated = assessmentsForCourse(dates.assignments, cid);
    return guideOffer({ list: dated, guides: list.guides, courseId: cid, topics, links: links ?? {}, today });
  }, [cid, list.loading, list.failed, list.guides, dates.assignments, topics, links, today]);
}

/** The guides the toolbar keeps, split into the page's course's and the rest. */
function useShown(list: GuidesState, view: GuidesView, courseId: string | null) {
  return React.useMemo(() => {
    const kept = view.savedOnly ? savedGuides(list.guides) : list.guides;
    const shown = sortGuides(searchGuides(kept, view.query), view.sort);
    // With no course (none this term) every guide is the student's own list.
    if (!courseId) return { own: shown, other: [] };
    return { own: shown.filter(g => g.course_id === courseId), other: shown.filter(g => g.course_id !== courseId) };
  }, [list.guides, view.savedOnly, view.query, view.sort, courseId]);
}

/** "CS 111 · 3 guides": the course's guides, all of them, once they are in. */
function metaLine(shell: ListShell, list: GuidesState): string | null {
  if (list.loading || list.failed) return shell.label || null;
  const cid = shell.course?.course_id;
  const count = cid ? list.guides.filter(g => g.course_id === cid).length : list.guides.length;
  return [shell.label, plural(count, "guide")].filter(Boolean).join(" · ");
}

/** The classes a dialog offers: its target term's, else the active term's. */
function dialogCourses(shell: ListShell, term: EnrolledState, semester: string | null | undefined): EnrolledCourse[] {
  return semester ? term.enrolled.filter(course => courseInTerm(course, semester)) : shell.courses;
}

export function GuidesHome({ now }: {
  /** Test seam: a fixed "now" for the cards' dates and the exams ahead. */
  now?: Date;
}) {
  const router = useRouter();
  const shell = useListShell({ today: now });
  const { userId, course, label, today } = shell;
  const cid = course?.course_id ?? null;
  const list = useGuides(userId);
  const term = useEnrolled(userId);
  const view = useGuidesView();
  const offer = useOffer(shell, list);
  const { own, other } = useShown(list, view, cid);
  const onCourse = cid ? { courseId: cid } : null;
  const dialog = view.dialog;

  return (
    <StudyListShell shell={shell} title="Study guides" meta={metaLine(shell, list)} testId="guides-home">
      {offer && cid && (
        <GuidesNext
          offer={offer}
          courseLabel={label}
          today={today}
          onMake={() => view.openDialog({ courseId: cid, assignmentId: offer.exam?.id ?? null })}
          onChoose={() => view.openDialog(onCourse)}
        />
      )}
      <GuidesLists list={list} view={view} own={own} other={other} now={today} enrolled={term.enrolled}
        onNew={() => view.openDialog(onCourse)} />
      {dialog && (
        <NewGuideModal
          userId={userId}
          courses={dialogCourses(shell, term, dialog.target?.semester)}
          coursesReady={term.ready}
          coursesFailed={term.failed}
          onRetryCourses={term.reload}
          semester={dialog.target?.semester || shell.semester}
          initialTarget={dialog.target ?? undefined}
          onClose={view.closeDialog}
          onCreated={guideId => router.push(studyGuideReaderHref(guideId))}
          onCreatedLater={list.reload}
          guides={list.guides}
          onContinue={guideId => router.push(studyGuideReaderHref(guideId, { next: true }))}
        />
      )}
    </StudyListShell>
  );
}
