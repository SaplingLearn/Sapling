/**
 * Courses a student types instead of finding them in the catalog: a code
 * (optional) and a name. Each one is private to the student who made it. In
 * the draft it is an OnboardingCourse marked `custom`, with an id of the
 * client's own; the save sends it as `custom_courses`, never in `course_ids`.
 */
import type { CustomCourseInput, OnboardingCourse } from "@/lib/api";

export const CUSTOM_CODE_MAX = 32;
export const CUSTOM_NAME_MAX = 120;
export const SCHOOL_NAME_MAX = 120;
/** The save takes at most this many courses, catalog and typed together
 * (backend ONBOARDING_MAX_COURSES). */
export const MAX_COURSES = 20;

const CUSTOM_PREFIX = "custom:";

/** Spaces collapsed and trimmed, cut to `max` characters. */
export function cleanText(typed: string, max: number): string {
  return typed.trim().replace(/\s+/g, " ").slice(0, max).trim();
}

/** The school name as the save sends it: null when there is none. */
export function cleanSchoolName(typed: string): string | null {
  return cleanText(typed, SCHOOL_NAME_MAX) || null;
}

/**
 * What makes two typed courses the same one: code and name, cleaned and
 * lowercased (case and spacing ignored). Each part is URI-encoded, which
 * leaves no "/" in it, so the pair joins without any two pairs colliding
 * ("Art: History" and "Art / History" stay apart).
 */
function customKey(code: string, name: string): string {
  const part = (v: string, max: number) => encodeURIComponent(cleanText(v, max).toLowerCase());
  return `${part(code, CUSTOM_CODE_MAX)}/${part(name, CUSTOM_NAME_MAX)}`;
}

/** A typed course for the draft, or null when it has no name. */
export function customCourse(code: string, name: string): OnboardingCourse | null {
  const course_code = cleanText(code, CUSTOM_CODE_MAX);
  const course_name = cleanText(name, CUSTOM_NAME_MAX);
  if (!course_name) return null;
  return { id: `${CUSTOM_PREFIX}${customKey(course_code, course_name)}`, course_code, course_name, custom: true };
}

export function isCustom(c: OnboardingCourse): boolean {
  return c.custom === true || c.id.startsWith(CUSTOM_PREFIX);
}

/** Whether the list already holds this typed course (the same code and name). */
export function hasCustom(courses: OnboardingCourse[], c: OnboardingCourse): boolean {
  const key = customKey(c.course_code, c.course_name);
  return courses.some(x => isCustom(x) && customKey(x.course_code, x.course_name) === key);
}

/** The picked list split the way the save sends it. */
export function splitCourses(courses: OnboardingCourse[]): { courseIds: string[]; custom: CustomCourseInput[] } {
  return {
    courseIds: courses.filter(c => !isCustom(c)).map(c => c.id),
    custom: courses.filter(isCustom).map(c => ({ course_code: c.course_code, course_name: c.course_name })),
  };
}

/** How a course is named in a line of text or a button's label. */
export function courseTitle(c: Pick<OnboardingCourse, "course_code" | "course_name">): string {
  return c.course_code || c.course_name;
}

export const CREDITS_MAX = 12;

/**
 * A credits field as the API takes it: null when empty, a whole number from
 * 1 to 12, or "invalid" for anything else (the form says so).
 */
export function parseCredits(typed: string): number | null | "invalid" {
  const t = typed.trim();
  if (!t) return null;
  const n = Number(t);
  if (!/^\d+$/.test(t) || !Number.isInteger(n) || n < 1 || n > CREDITS_MAX) return "invalid";
  return n;
}

export const CREDITS_INVALID = `Credits are a whole number from 1 to ${CREDITS_MAX}, or left empty.`;

/** A typed course's description (what the tutor reads about it). */
export const DESCRIPTION_MAX = 1000;
export const DESCRIPTION_HELP = "The tutor uses this to understand your course.";

/** A description field as the API takes it: trimmed, null when empty. */
export function cleanDescription(typed: string): string | null {
  return typed.trim().slice(0, DESCRIPTION_MAX) || null;
}
