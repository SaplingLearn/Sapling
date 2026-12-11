/**
 * The way back to the Tutor (the owner's "Tutor artifacts: what goes where",
 * 2026-12-06, step 6). Every "Open in …" the Tutor shows carries `?return=`
 * the exact place it was opened from: a session or chat, a course page, or
 * the Tutor home. The page it opens (Quiz, Flashcards, a study guide, the
 * Notetaker, the Library) puts its back link there instead of its own
 * default. A page opened from anywhere else has no `return` and keeps its
 * own back link.
 *
 * `return` is a same-origin relative PATH and nothing else, checked by the
 * quiz's own rule (`isSafeReturnPath`): anything else is an open redirect off
 * a link a student would trust, and is ignored.
 */
import { isSafeReturnPath } from "@/lib/quiz/source";

export const RETURN_PARAM = "return";

/** The Tutor home, on a course when one is chosen. */
export function tutorHomeHref(courseId?: string | null): string {
  return courseId ? `/learn?${new URLSearchParams({ course: courseId })}` : "/learn";
}

/** A course's page in the Tutor. */
export function tutorCourseHref(courseId: string): string {
  return `/learn?${new URLSearchParams({ course: courseId, view: "course" })}`;
}

/** New plan in the Tutor for a course: with `milestone` (an exam's or an
 *  assignment's id), that one picked under "Studying for" (the calendar's
 *  Prepare); without, nothing picked (New plan's own default). */
export function tutorNewPlanHref(courseId: string, milestone?: string | null): string {
  const id = milestone?.trim();
  return `/learn?${new URLSearchParams(id ? { course: courseId, milestone: id } : { course: courseId, view: "new-plan" })}`;
}

/** One session or chat in the Tutor (open, or read-only once ended). */
export function tutorSessionHref(sessionId: string): string {
  return `/learn?${new URLSearchParams({ resume: sessionId })}`;
}

/** The page's safe `?return=`, or null. */
export function readReturn(params: { get(name: string): string | null } | null | undefined): string | null {
  const value = params?.get(RETURN_PARAM)?.trim() ?? null;
  return isSafeReturnPath(value) ? value : null;
}

/** `href` with `?return=<to>` added; `href` unchanged when `to` is not a safe path. */
export function withReturn(href: string, to: string | null | undefined): string {
  if (!isSafeReturnPath(to)) return href;
  const [path, hash = ""] = href.split("#", 2);
  const sep = path.includes("?") ? "&" : "?";
  return `${path}${sep}${new URLSearchParams({ [RETURN_PARAM]: to })}${hash ? `#${hash}` : ""}`;
}

/** What a back link to a return path says: the page's name, by its path. */
const NAMES: Record<string, string> = { "/learn": "Tutor", "/study": "Study", "/dashboard": "Dashboard" };

/** The back link to a return path: where it goes and what it says. */
export function returnBack(to: string): { href: string; label: string } {
  return { href: to, label: NAMES[to.split(/[?#]/)[0]] ?? "Back" };
}
