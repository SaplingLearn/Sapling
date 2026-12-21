"use client";
/**
 * Study: the one-page-per-course hub (design "Sapling Study v3").
 *
 * The pre-redesign screen that lived here — a TopBar with a Study
 * Guide / Flashcards / Quiz tab strip wrapping two panes — is gone. Its panes
 * are pages of their own now, which is where the hub's tool buttons point:
 *
 *   Study Guide .... /study/guide
 *   Flashcards ..... /flashcards
 *   Quiz ........... /quiz
 *
 * `?mode=guide` / `?mode=cards` were that screen's two panes; they are kept
 * only as redirects so an open tab, a bookmark or a stale link still lands
 * somewhere real instead of on a hub that silently ignores the parameter.
 *
 * The learning loop's reviews (PKG-12; spec §11.3): the review queue and the
 * retention check, each opening in the hub's modal. Their box (`railReviews`)
 * shows only on the no-course hub; with a course, `reviewModals` hosts the
 * retention check the deep link opens.
 * `?retention-course=<id>` (lib/RetentionDueContext's deep link, and the Study
 * nav item's retention-due dot) opens the retention check on that course, so a
 * retired `?mode=cards` link that carries one lands here, not on Flashcards.
 */
import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useUser } from "@/context/UserContext";
import { useIsMobile } from "@/lib/useIsMobile";
import { useActiveSemester, courseInTerm } from "@/lib/useActiveSemester";
import type { EnrolledCourse } from "@/lib/api";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import { StudyHub } from "../study/StudyHub";
import { studyGuideHref } from "@/lib/toolHrefs";
import { RailReviews, ReviewModals, useReviewQueue } from "../learn/review/RailReviews";

/** The retention check's deep-link parameter (RetentionDueContext). */
const RETENTION_PARAM = "retention-course";

/** Where a retired `?mode=` lands. Flashcards keeps the course; the Study
 *  Guides home lists every class, so it takes none. A cards link that names a
 *  retention course is the learning loop's "open the retention check": that
 *  check lives on this hub, so it stays here without the retired `mode`. */
function retiredModeHref(mode: string, course: string | null, retentionCourse: string | null): string | null {
  if (mode === "guide") return studyGuideHref();
  if (mode === "cards" && retentionCourse) {
    return `/study?${new URLSearchParams({ [RETENTION_PARAM]: retentionCourse })}`;
  }
  if (mode === "cards") {
    const p = new URLSearchParams();
    if (course) p.set("course", course);
    return p.size ? `/flashcards?${p.toString()}` : "/flashcards";
  }
  return null;
}

/** `scoped`, plus the deep-linked course from `all` when the scope left it out. */
function withLinkedCourse(scoped: EnrolledCourse[], all: EnrolledCourse[], linked: string | null): EnrolledCourse[] {
  if (!linked || scoped.some(c => c.course_id === linked)) return scoped;
  const course = all.find(c => c.course_id === linked);
  return course ? [...scoped, course] : scoped;
}

export function Study() {
  const isMobile = useIsMobile();
  const router = useRouter();
  const { userId, userReady } = useUser();
  const searchParams = useSearchParams();
  const coursesRead = useRead(userReady && userId ? reads.courses(userId) : null);
  const courses = React.useMemo(() => coursesRead.data?.courses ?? [], [coursesRead.data]);
  // A failed load is not a loading one: the hub shows its empty state rather
  // than a skeleton that never resolves.
  const coursesReady = coursesRead.data !== undefined || !!coursesRead.error;
  const [activeSemester, , semesterHydrated] = useActiveSemester();

  const mode = searchParams.get("mode");
  const retentionCourse = searchParams.get(RETENTION_PARAM);
  const redirectTo = mode ? retiredModeHref(mode, searchParams.get("course"), retentionCourse) : null;

  React.useEffect(() => {
    // `replace`, not `push`: the retired URL must not sit in history, or Back
    // from the tool bounces through it straight forward again.
    if (redirectTo) router.replace(redirectTo);
  }, [redirectTo, router]);

  // Scope the hub's course picker to the active semester's courses. Study has
  // no graph fetch of its own, so this client-side filter is all it needs.
  const scopedCourses = React.useMemo(
    () => (activeSemester ? courses.filter(c => courseInTerm(c, activeSemester)) : courses),
    [courses, activeSemester],
  );
  // The retention check offers the same courses, plus the one a deep link names
  // when it is the student's but outside the active semester: the link is
  // about that course, so the check must not quietly switch to another.
  const retentionCourses = React.useMemo(
    () => withLinkedCourse(scopedCourses, courses, retentionCourse),
    [scopedCourses, courses, retentionCourse],
  );

  // The review queue for the hub with a course: its Flashcards card says what
  // is due and opens the queue ("Review now", owner 2026-12-11).
  const reviews = useReviewQueue(retentionCourse ?? "");

  // Render nothing for the one frame a retired `?mode=` is being replaced:
  // flashing the hub first reads as the navigation having failed.
  if (redirectTo) return null;

  return (
    <StudyHub
      courses={scopedCourses}
      coursesReady={coursesReady}
      semester={activeSemester}
      semesterReady={semesterHydrated}
      initialCourseId={searchParams.get("course")}
      // A Study list page's sidebar opens the hub on an exam (`studyHref`'s `exam`).
      initialExamId={searchParams.get("exam")}
      isMobile={isMobile}
      // The Review box shows only with no course this term (reviews due in an
      // earlier term's courses); with a course the hub has no Review box
      // (owner, 2026-12-10): the Flashcards card opens the queue, and the
      // retention deep link the check.
      railReviews={<RailReviews courses={retentionCourses} retentionCourse={retentionCourse ?? ""} />}
      review={{ due: reviews.count ?? 0, open: () => reviews.setOpen("review") }}
      reviewModals={<ReviewModals queue={reviews} courses={retentionCourses} />}
    />
  );
}
