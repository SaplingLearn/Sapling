/**
 * The library pane's documents: MA 242's files in the library's own shape
 * (lib/types Document), each with the summary and the concepts the upload
 * pipeline gives a document, for the app's own row model (library/rowModel)
 * and cards (library/LibraryPanel DocCard). The tutor's recording above
 * cites the Lecture 9 notes; the study guide's sources are Lectures 14 and
 * 15. A card's miniature page shows a summary's first two sentences, then
 * the first concept, over the format badge's corner: the first two are kept
 * short, so the concept's line clears the badge. Nothing here is fetched.
 */
import { rowView, type RowView } from '@/components/library/rowModel';
import type { EnrolledCourse } from '@/lib/api';
import type { Document as Doc } from '@/lib/types';
import { THREAD_CONCEPT } from '@/lib/landing/thread';
import { MA242 } from './semester';

const doc = (
  id: string, file_name: string, category: Doc['category'], page_count: number | null,
  created_at: string, summary: string, concepts: string[],
): Doc => ({
  id: `sample-doc-${id}`,
  user_id: 'sample-student',
  course_id: MA242.course_id,
  file_name,
  category,
  summary,
  concept_notes: concepts.map((name) => ({ name, description: '' })),
  page_count,
  created_at,
  processed_at: created_at,
});

export const LIBRARY_DOCS: readonly Doc[] = [
  doc('lecture-14', 'Lecture 14 slides.pdf', 'slides', 32, '2026-10-06T15:00:00Z',
    'Eigenvalues and eigenvectors. Where Av = λv comes from. The characteristic polynomial, with 2 × 2 and 3 × 3 examples.',
    [THREAD_CONCEPT, 'Determinants']),
  doc('lecture-15', 'Lecture 15 slides.pptx', 'slides', 28, '2026-10-08T15:00:00Z',
    'Diagonalization: A = PDP⁻¹. When n eigenvectors are enough. Why repeated eigenvalues can fall short.',
    ['Diagonalization', THREAD_CONCEPT]),
  doc('lecture-9', 'Lecture 9 notes.docx', 'lecture_notes', null, '2026-09-24T19:30:00Z',
    'Determinants, two ways. Invertible exactly when det A ≠ 0. Cofactor expansion and row reduction, side by side.',
    ['Determinants']),
  doc('ps-6', 'Problem set 6.pdf', 'assignment', 4, '2026-10-08T21:00:00Z',
    'Eigenvalues by hand. Six problems on characteristic polynomials. Due Wednesday 14 October.',
    [THREAD_CONCEPT]),
  doc('reading', 'Chapter 6 reading.pdf', 'reading', 24, '2026-10-05T12:00:00Z',
    'Introduction to eigenvalues. Diagonalizing a matrix. The assigned reading for weeks 6 and 7.',
    [THREAD_CONCEPT, 'Diagonalization']),
  doc('lecture-13', 'Lecture 13 notes.docx', 'lecture_notes', null, '2026-10-01T19:30:00Z',
    'Vector spaces and subspaces. Span, basis and dimension. The rank of a matrix.',
    ['Vector spaces']),
  doc('exam-2-topics', 'Exam 2 topics.pdf', 'other', 2, '2026-10-09T16:00:00Z',
    'What Exam 2 covers. Lectures 10 to 16, eigenvalues included. One page of notes allowed.',
    [THREAD_CONCEPT, 'Determinants']),
  doc('syllabus', 'MA 242 syllabus.pdf', 'syllabus', 6, '2026-09-02T14:00:00Z',
    'Linear Algebra, Fall 2026. Weights, exam dates, policies. Problem sets 20%, quizzes 15%, two exams 20% each, final 25%.',
    []),
];

const COURSE_MAP = new Map<string, EnrolledCourse>([[MA242.course_id, MA242]]);

/** Each document as the library draws it, in a course's own folder (no
 *  course column), with no search and nothing leaving. */
export const LIBRARY_VIEWS: readonly { doc: Doc; view: RowView }[] = LIBRARY_DOCS.map((d, index) => ({
  doc: d,
  view: rowView({ doc: d, index, q: '', courses: COURSE_MAP, leaving: false, showCourse: false }),
}));

export const LIBRARY_SUMMARY =
  'MA 242’s files in the library: Lecture 14 and 15 slides, Problem set 6, the chapter 6 reading, the Lecture 9 and 13 notes, the Exam 2 topics sheet and the syllabus, each with the summary and the concepts Sapling read from it.';
