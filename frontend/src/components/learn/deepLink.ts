// The Learn deep links LoopLearn reads (moved out of LoopLearn.tsx unchanged).
import { useEffect, useRef } from "react";
import { readResumeParam } from "./resumeParam";

/** The Learn deep links (Dashboard, Tree, notetaker, quiz): read ONCE at mount,
 *  so a consumed `?resume=` never re-applies on a session or course switch.
 *  `note`: Send to tutor's note, whose title is `topic`. `concept` (#866 K05):
 *  the node id of the concept a "learn this" link is about (`topic` is its name),
 *  or Send to tutor's linked concepts, comma-joined. `milestone` (with
 *  `course`): the calendar's Prepare opens that exam's milestone page.
 *  `view=course` (with `course`): the course's page, the way back from a page
 *  the course page opened (lib/returnTarget.ts `tutorCourseHref`);
 *  `view=new-plan`: New plan for the course (`tutorNewPlanHref`). */
export type DeepLink = { resume: string | null; topic: string; course: string; mode: string; suggest: string; note: string; concept: string; milestone: string; view: string };
export const readDeepLink = (p: { get(name: string): string | null }): DeepLink => ({
  resume: readResumeParam(p),
  topic: (p.get("topic") ?? "").trim(),
  course: (p.get("course") ?? "").trim(),
  mode: (p.get("mode") ?? "").trim(),
  suggest: (p.get("suggest") ?? "").trim(),
  note: (p.get("note") ?? "").trim(),
  concept: (p.get("concept") ?? "").trim(),
  milestone: (p.get("milestone") ?? "").trim(),
  view: (p.get("view") ?? "").trim(),
});
export const hasDeepLink = (d: DeepLink) => !!(d.resume || d.topic || d.course || d.mode || d.suggest || d.note || d.concept || d.milestone || d.view);

/** `?course=…&milestone=…`: once the student's courses are in and the course is
 *  theirs, start a plan for that milestone (New plan, the exam picked), once. */
export function useMilestoneLink(d: DeepLink, courses: readonly { course_id: string }[] | null, show: (courseId: string, milestone: string) => void) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !d.milestone || !d.course || !courses?.some((c) => c.course_id === d.course)) return;
    done.current = true;
    show(d.course, d.milestone);
  }, [d, courses, show]);
}

/** Once the student's courses are in and `?course=` is theirs, run `show` for
 *  `?view=<view>`, once. */
function useViewLink(d: DeepLink, courses: readonly { course_id: string }[] | null, view: string, show: (courseId: string) => void) {
  const done = useRef(false);
  useEffect(() => {
    if (done.current || d.view !== view || !d.course || !courses?.some((c) => c.course_id === d.course)) return;
    done.current = true;
    show(d.course);
  }, [d, courses, view, show]);
}

/** `?course=…&view=course`: open the course's page, once (the way back from a
 *  page the course page opened). */
export function useCourseLink(d: DeepLink, courses: readonly { course_id: string }[] | null, show: (courseId: string) => void) {
  useViewLink(d, courses, "course", show);
}

/** `?course=…&view=new-plan`: open New plan for the course with nothing picked
 *  (its own default target), once: the Study hub's Ask Clov with no exam
 *  selected (lib/returnTarget.ts `tutorNewPlanHref`). */
export function useNewPlanLink(d: DeepLink, courses: readonly { course_id: string }[] | null, show: (courseId: string) => void) {
  useViewLink(d, courses, "new-plan", show);
}
