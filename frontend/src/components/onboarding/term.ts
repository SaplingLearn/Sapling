/**
 * The term the courses picked in onboarding are enrolled into, as the server
 * names it (GET /api/onboarding/term). Never worked out from the browser's
 * clock: between two terms the server enrolls into the NEXT one.
 */
import { fetchJSON } from "@/lib/api";

/** The term's label ("Fall 2026"); null when the server has no term. */
export type CourseTermLoader = () => Promise<{ label?: string | null }>;

export const onboardingCourseTerm: CourseTermLoader = () =>
  fetchJSON<{ label: string | null }>("/api/onboarding/term");
