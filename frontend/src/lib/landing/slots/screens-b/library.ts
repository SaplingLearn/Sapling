/**
 * The desk's library (screens variant b): MA 242's documents in the sample
 * semester, in the documents API's own shape (lib/types Document), for the
 * Library's own list rows (components/library LibraryList, rowModel). The
 * two lectures are the ones the study guide cites (lib/landing/guide
 * "Lecture 14 slides", "Lecture 15 slides"); the syllabus is the one the
 * calendar's dates and the gradebook's weights were read off. Each summary
 * is a line as the upload pipeline writes one. Nothing here is fetched.
 */
import type { EnrolledCourse } from '@/lib/api';
import type { Document as Doc } from '@/lib/types';
import { THREAD_COURSE_ID } from '@/lib/landing/thread';

const doc = (id: string, file_name: string, category: Doc['category'], page_count: number, created_at: string, summary: string, concept: string): Doc => ({
  id,
  user_id: 'sample-student',
  course_id: THREAD_COURSE_ID,
  file_name,
  category,
  summary,
  concept_notes: [{ name: concept, description: '' }],
  folder_id: null,
  page_count,
  created_at,
  processed_at: created_at,
});

/** Newest first, as the Library sorts by default. */
export const DESK_DOCS: Doc[] = [
  doc('lecture-15', 'Lecture 15 slides.pptx', 'slides', 22, '2026-10-15T15:10:00', 'Diagonalization: A = PDP⁻¹ when A has n independent eigenvectors.', 'Diagonalization'),
  doc('lecture-14', 'Lecture 14 slides.pdf', 'slides', 31, '2026-10-13T15:05:00', 'Eigenvalues and eigenvectors: Av = λv and the characteristic polynomial.', 'Eigenvalues'),
  doc('ps6', 'Problem set 6.pdf', 'assignment', 4, '2026-10-08T09:30:00', 'Determinants, and a first look at eigenvalues. Due Wednesday.', 'Determinants'),
  doc('syllabus', 'MA 242 syllabus.pdf', 'syllabus', 6, '2026-09-01T11:00:00', 'Dates and weights: problem sets 25%, quizzes 15%, exams 60%.', 'Vector spaces'),
];

/** The course the rows belong to (the list is inside it, so no course column). */
export const DESK_LIBRARY_COURSES = new Map<string, EnrolledCourse>([
  [
    THREAD_COURSE_ID,
    {
      enrollment_id: `${THREAD_COURSE_ID}-enrollment`,
      course_id: THREAD_COURSE_ID,
      course_code: 'MA 242',
      course_name: 'Linear Algebra',
      school: '',
      department: '',
      color: null,
      nickname: null,
      node_count: 0,
      enrolled_at: '2026-08-31',
      term: 'Fall 2026',
    },
  ],
]);
