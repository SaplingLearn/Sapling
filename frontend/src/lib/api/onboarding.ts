import { fetchJSON } from './client';

// First-run course search and the profile submit:
// backend/routes/onboarding.py.

export interface OnboardingCourse {
  id: string;
  course_code: string;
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
  /** Catalog course ids; empty when the student will add their courses later. */
  course_ids: string[];
  /** Under 18: the account starts with a private profile and class sharing off. */
  under_18: boolean;
  /** The Terms and Privacy Policy versions agreed to (lib/legal/versions.ts).
   * Anything but the current ones is a 422 `legal_outdated`. */
  accepted_terms_version: string;
  accepted_privacy_version: string;
}

export interface OnboardingProfileResult {
  ok: boolean;
  user_id: string;
  /** How many of `course_ids` the student was enrolled in. */
  courses_linked: number;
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
    // Deploy-skew shim (PKG-14b): the pre-launch backend still REQUIRES
    // `learning_style` (a bare str), the post-launch one ignores it. Sending ""
    // keeps onboarding working whichever deploys first (the frontend worker or
    // Railway). Remove once both run PKG-14b.
    body: JSON.stringify({ ...payload, learning_style: '' }),
    signal: init?.signal,
  });
