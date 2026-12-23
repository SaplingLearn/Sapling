import { fetchJSON } from './client';
import { applySkill } from '@/lib/levels';
import type { WithCrisisSupport } from '@/lib/crisisSupport';

// Courses, enrollments, terms and the concept graph they hang off:
// backend/routes/graph.py over services/graph_service.py, and the term list
// from routes/academics.py over services/academics.py.

// Graph
export const getGraph = (userId: string, semester?: string) => // the loop on: each concept's score and tier are its skill (lib/levels.ts)
  fetchJSON<{ nodes: any[]; edges: any[]; stats: any }>(`/api/graph/${userId}${semester ? `?semester=${encodeURIComponent(semester)}` : ""}`)
    .then(applySkill);

export const getRecommendations = (userId: string, semester?: string) =>
  fetchJSON<{ recommendations: any[] }>(
    `/api/graph/${userId}/recommendations${semester ? `?semester=${encodeURIComponent(semester)}` : ""}`,
  );

export interface EnrolledCourse {
  enrollment_id: string;
  course_id: string;
  course_code: string;
  course_name: string;
  school: string;
  department: string;
  color: string | null;
  nickname: string | null;
  node_count: number;
  enrolled_at: string;
  description?: string | null; // the catalog's blurb, or a typed course's own description (courses.description)
  // Human term label of the offering the enrollment hangs off, e.g. "Fall 2025".
  // The backend emits "" when the offering has no term joined — treat it as unknown,
  // never as a past term. This is the REPRESENTATIVE (most-recent) term of a course
  // that the backend collapses to one row per abstract course_id (#449); use `terms`
  // (below) for semester membership so a course enrolled across terms shows on each.
  term: string;
  // Every term label this abstract course is enrolled in (Fall 2025 + Spring 2026 for
  // a re-take), alongside `enrollment_ids`. Present since the get_courses collapse;
  // optional for backward-compat. Filter/scope by membership, not the singular `term`.
  terms?: string[];
  enrollment_ids?: string[];
  // A course the student typed themselves (POST .../courses/custom): private
  // to them, no classmates, no catalog. Its course_code may be "".
  custom?: boolean;
  // The course's credits (catalog or typed); null when it declares none. The
  // GPA weighs a course by it.
  credits?: number | null;
}

export const getCourses = (userId: string) =>
  fetchJSON<{ courses: EnrolledCourse[] }>(`/api/graph/${userId}/courses`);

export const addCourse = (userId: string, courseId: string, color?: string, nickname?: string, term?: string) =>
  fetchJSON<{ course_id: string; already_existed: boolean; term?: string; error?: string }>(`/api/graph/${userId}/courses`, {
    method: 'POST',
    body: JSON.stringify({ course_id: courseId, ...(color ? { color } : {}), ...(nickname ? { nickname } : {}), ...(term ? { term } : {}) }),
  });

// A course the student types (code optional, name required): created private
// to them and enrolled like addCourse. Typing the same code + name again reuses
// their course (already_existed when it is already enrolled that term).
export const addCustomCourse = (
  userId: string,
  body: {
    course_code: string; course_name: string; color?: string; nickname?: string; term?: string;
    /** A whole number, 1 to 12; left out for none. */
    credits?: number | null;
    /** At most 1000 characters; left out for none. */
    description?: string | null;
  },
) =>
  // A code, name or description the crisis screen flagged answers 200 with
  // `crisis_support` (and `reply`), `course_id: null`, and saves nothing.
  fetchJSON<{ course_id: string | null; already_existed: boolean; term?: string; reply?: string } & WithCrisisSupport>(`/api/graph/${userId}/courses/custom`, {
    method: 'POST',
    body: JSON.stringify({
      course_code: body.course_code,
      course_name: body.course_name,
      ...(body.color ? { color: body.color } : {}),
      ...(body.nickname ? { nickname: body.nickname } : {}),
      ...(body.term ? { term: body.term } : {}),
      ...(body.credits != null ? { credits: body.credits } : {}),
      ...(body.description ? { description: body.description } : {}),
    }),
  });

export interface CustomCoursePatch {
  course_code?: string;
  course_name?: string;
  /** A whole number, 1 to 12; null clears it. */
  credits?: number | null;
  /** At most 1000 characters; null clears it. */
  description?: string | null;
}

// Edits one of the student's own courses (404 for any other course). A code +
// name another of their own courses already has is a 409 `course_exists`.
export const updateCustomCourse = (userId: string, courseId: string, patch: CustomCoursePatch) =>
  // Crisis-screened like the add: a flagged edit answers 200 with
  // `crisis_support`, `course_id: null`, and changes nothing.
  fetchJSON<({ course_id: string; course_code: string; course_name: string; credits: number | null; custom: true }
    | { course_id: null; reply?: string }) & WithCrisisSupport>(
    `/api/graph/${userId}/courses/${encodeURIComponent(courseId)}/custom`,
    { method: 'PATCH', body: JSON.stringify(patch) },
  );

// Drops ONE term's enrollment (#766): `term` is the semester label to drop;
// omitted = the backend's current term. Other terms' gradebooks survive.
export const deleteCourse = (userId: string, courseId: string, term?: string) =>
  fetchJSON<{ deleted: boolean }>(
    `/api/graph/${userId}/courses/${encodeURIComponent(courseId)}${term ? `?term=${encodeURIComponent(term)}` : ''}`,
    { method: 'DELETE' }
  );

export const updateCourseColor = (userId: string, courseId: string, color: string) =>
  fetchJSON<{ updated: boolean }>(
    `/api/graph/${userId}/courses/${encodeURIComponent(courseId)}/color`,
    { method: 'PATCH', body: JSON.stringify({ color }) }
  );

export const describeConcept = (userId: string, concept: string, courseLabel?: string) =>
  fetchJSON<{ description: string }>(
    `/api/graph/${userId}/concept-description`,
    { method: 'POST', body: JSON.stringify({ concept, course_label: courseLabel ?? null }) }
  );

// Manual add-concept (#330). Returns the CANONICAL node — freshly created,
// or the dedup survivor when the (case/whitespace-insensitive) name already
// existed on this course — plus the merge flag the UI toasts on.
export const addGraphNode = (
  userId: string,
  body: { concept_name: string; course_id: string; anchor_node_id?: string },
) =>
  fetchJSON<{
    node: {
      id: string; concept_name: string; course_id: string | null;
      mastery_score: number; mastery_tier: string;
    };
    already_existed: boolean;
  }>(`/api/graph/${userId}/nodes`, { method: 'POST', body: JSON.stringify(body) });

export const deleteGraphNode = (userId: string, nodeId: string) =>
  fetchJSON<{ deleted: boolean }>(
    `/api/graph/${userId}/nodes/${encodeURIComponent(nodeId)}`,
    { method: 'DELETE' }
  );

// ── Semesters ────────────────────────────────────────────────────────────────

export interface Semester {
  id: string;
  term: string;
  year: number;
  label: string;
  start_date: string;
  end_date: string;
  // year * 10 + term ordinal (Spring=1, Summer=2, Fall=3, Winter=4) — the
  // canonical ordering key; the backend serves terms sort_key-descending.
  sort_key: number;
}

// current_term_id: the server's current term (#766), preferred over the browser clock. enroll_term_id: the term a
// new enrollment goes to (the upcoming one once the current has ended; absent on an older backend). lib/semesters.ts.
export interface SemestersResponse { semesters: Semester[]; current_term_id?: string | null; enroll_term_id?: string | null }
export const getSemesters = () => fetchJSON<SemestersResponse>('/api/semesters');
