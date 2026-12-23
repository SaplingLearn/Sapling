import { fetchJSON } from './client';
import type { WithCrisisSupport } from '@/lib/crisisSupport';

// First-run course search and the profile submit:
// backend/routes/onboarding.py.

export interface OnboardingCourse {
  id: string;
  /** "" for a typed course given no code. */
  course_code: string;
  course_name: string;
  /** A course the student typed (not from the catalog): its id is the
   * client's own (`custom:<slug>`), and the save sends it in `custom_courses`. */
  custom?: true;
}

/** A course the student typed: private to them, never in the catalog. */
export interface CustomCourseInput {
  /** Optional: "" when the student gave no code. At most 32 characters. */
  course_code: string;
  /** 1..120 characters. */
  course_name: string;
}

export const onboardingCoursesSearch = (q: string) =>
  fetchJSON<{ courses: OnboardingCourse[] }>(
    `/api/onboarding/courses${q ? `?q=${encodeURIComponent(q)}` : ''}`,
  );

export interface OnboardingProfilePayload {
  user_id: string;
  first_name: string;
  last_name: string;
  year: string;
  /** The studies screen's answers; either may be empty or left out. */
  majors?: string[];
  minors?: string[];
  /** Catalog course ids; empty when the student will add their courses later. */
  course_ids: string[];
  /** The courses the student typed (always sent; empty when none). */
  custom_courses: CustomCourseInput[];
  /** The school a student not at Boston University typed; null otherwise
   * (always sent, so the body's keys are the same for every student). */
  school_name: string | null;
  /** Under 18: the account starts with a private profile and class sharing off. */
  under_18: boolean;
  /** The Terms and Privacy Policy versions agreed to (lib/legal/versions.ts).
   * Anything but the current ones is a 422 `legal_outdated`. */
  accepted_terms_version: string;
  accepted_privacy_version: string;
}

export interface OnboardingProfileResult {
  /** false only when the crisis screen fired on a typed course: nothing was
   *  saved, and `crisis_support` (with `reply`) is the card to show. */
  ok: boolean;
  user_id: string;
  /** How many courses the student was enrolled in: catalog and typed alike. */
  courses_linked: number;
  reply?: string;
  crisis_support?: WithCrisisSupport["crisis_support"];
}

/** 409 when the account finished onboarding already; 403 `not_approved` (in
 * `detail.code`); 422 `legal_outdated` / `no_known_courses` (in `detail.code`)
 * save nothing; a malformed body is a plain validation 422 (`detail: [...]`). */
export const submitOnboardingProfile = (
  payload: OnboardingProfilePayload,
  init?: { signal?: AbortSignal },
) =>
  fetchJSON<OnboardingProfileResult>('/api/onboarding/profile', {
    method: 'POST',
    body: JSON.stringify(payload),
    signal: init?.signal,
  });
