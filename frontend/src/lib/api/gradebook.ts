import { fetchJSON } from './client';
import { uploadDocument } from './documents';
import type {
  ExtractedSyllabusCategory,
  GpaReport,
  GradebookCourse,
  GradebookSummary,
  GradeCategory,
  GradedAssignment,
  LetterScaleTier,
} from '@/lib/types';

// Grades: the summary, a course's categories and assignments, GPA, the letter
// scale, curve settings and the syllabus apply/upload — backend/routes/gradebook.py
// over services/gradebook/.

export const getGradebookSummary = (userId: string, semester: string) =>
  fetchJSON<GradebookSummary>(
    `/api/gradebook/summary?user_id=${encodeURIComponent(userId)}&semester=${encodeURIComponent(semester)}`,
  );

// `semester` pins which enrollment of the course to load (a course can be
// taken in several terms, #139); omitted = the backend resolves the current
// term with its single-offering fallback.
export const getGradebookCourse = (userId: string, courseId: string, semester?: string) =>
  fetchJSON<GradebookCourse>(
    `/api/gradebook/courses/${encodeURIComponent(courseId)}?user_id=${encodeURIComponent(userId)}` +
      (semester ? `&semester=${encodeURIComponent(semester)}` : ''),
  );

// Credit-weighted GPA. Without `semester`: the cumulative/transcript report
// across all terms (scope "cumulative"); with it: that one term.
export const getGpa = (userId: string, semester?: string) =>
  fetchJSON<GpaReport>(
    `/api/gradebook/gpa?user_id=${encodeURIComponent(userId)}` +
      (semester ? `&semester=${encodeURIComponent(semester)}` : ''),
  );

// Course-keyed gradebook MUTATIONS below take the same optional `semester`
// (term-label body field, matching the backend body models) as
// getGradebookCourse: the backend resolves (course, semester) to ONE
// enrollment, and without the term a write from an archived term's page
// would silently land on the current term's enrollment (#139/#468).
// Id-keyed calls (deleteCategory, update/deleteGradedAssignment) resolve by
// row ownership and don't need it. `JSON.stringify` drops an undefined
// `semester`, so the wire format is unchanged when unset.
export const createCategory = (
  userId: string,
  courseId: string,
  name: string,
  weight: number,
  semester?: string,
) =>
  fetchJSON<{ category: GradeCategory }>(
    `/api/gradebook/courses/${encodeURIComponent(courseId)}/categories`,
    { method: 'POST', body: JSON.stringify({ user_id: userId, semester, name, weight }) },
  );

export const bulkUpdateCategories = (
  userId: string,
  courseId: string,
  categories: { id?: string; name: string; weight: number; sort_order: number; drop_lowest: number }[],
  semester?: string,
) =>
  fetchJSON<{ categories: GradeCategory[] }>(
    `/api/gradebook/courses/${encodeURIComponent(courseId)}/categories`,
    { method: 'PATCH', body: JSON.stringify({ user_id: userId, semester, categories }) },
  );

export const deleteCategory = (userId: string, categoryId: string) =>
  fetchJSON<{ deleted: true }>(
    `/api/gradebook/categories/${encodeURIComponent(categoryId)}?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );

export const createGradedAssignment = (
  userId: string,
  courseId: string,
  fields: Partial<Omit<GradedAssignment, 'id' | 'course_id' | 'source' | 'gradescope_assignment_path' | 'gradescope_assignment_url'>> & { title: string },
  semester?: string,
) =>
  fetchJSON<{ assignment: GradedAssignment }>('/api/gradebook/assignments', {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, course_id: courseId, semester, ...fields }),
  });

export const updateGradedAssignment = (
  userId: string,
  assignmentId: string,
  fields: Partial<Omit<GradedAssignment, 'id' | 'course_id' | 'source' | 'gradescope_assignment_path' | 'gradescope_assignment_url'>>,
) =>
  fetchJSON<{ updated: boolean }>(
    `/api/gradebook/assignments/${encodeURIComponent(assignmentId)}`,
    { method: 'PATCH', body: JSON.stringify({ user_id: userId, ...fields }) },
  );

export const deleteGradedAssignment = (userId: string, assignmentId: string) =>
  fetchJSON<{ deleted: true }>(
    `/api/gradebook/assignments/${encodeURIComponent(assignmentId)}?user_id=${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );

export const setLetterScale = (
  userId: string,
  courseId: string,
  scale: LetterScaleTier[] | null,
  semester?: string,
) =>
  fetchJSON<{ updated: true; letter_scale: LetterScaleTier[] | null }>(
    `/api/gradebook/courses/${encodeURIComponent(courseId)}/scale`,
    { method: 'PATCH', body: JSON.stringify({ user_id: userId, semester, scale }) },
  );

export async function setCurveSettings(
  userId: string,
  courseId: string,
  settings: {
    curve_mode?: "raw" | "curved";
    curve_avg_target?: number | null;
    curve_sd_delta?: number | null;
    curve_final_mean?: number | null;
    curve_final_sd?: number | null;
  },
  semester?: string,
): Promise<{ updated: boolean }> {
  return fetchJSON(`/api/gradebook/courses/${encodeURIComponent(courseId)}/curve`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user_id: userId, semester, ...settings }),
  });
}

export const applySyllabus = (payload: {
  userId: string;
  courseId: string;
  docId: string;
  categories: { name: string; weight: number; sort_order: number }[];
  assignments: { title: string; due_date: string | null; assignment_type: string | null; notes: string | null }[];
}) =>
  fetchJSON<{ course: GradebookCourse }>('/api/gradebook/syllabus/apply', {
    method: 'POST',
    body: JSON.stringify({
      user_id: payload.userId,
      course_id: payload.courseId,
      doc_id: payload.docId,
      categories: payload.categories,
      assignments: payload.assignments,
    }),
  });

// Typed helper for syllabus uploads — wraps the existing FormData-based
// uploadDocument and narrows the response. Existing callers of uploadDocument
// remain untouched.
export interface UploadSyllabusResponse {
  id: string;
  doc_id?: string;
  category: string;
  summary: string | null;
  categories: ExtractedSyllabusCategory[];
  assignments: { title: string; due_date: string | null; assignment_type: string | null; notes: string | null }[];
}
export const uploadSyllabus = (input: {
  userId: string;
  courseId: string;
  file: File;
}): Promise<UploadSyllabusResponse> => {
  const fd = new FormData();
  fd.append('user_id', input.userId);
  fd.append('course_id', input.courseId);
  fd.append('category', 'syllabus');
  fd.append('file', input.file);
  return uploadDocument(fd);
};
