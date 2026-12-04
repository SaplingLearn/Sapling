/**
 * Six of MA 242’s files in the Library, for the screens rail (variant c),
 * as the documents API returns them once the upload pipeline has read them:
 * a type, a summary and the concepts it found (lib/types Document). Each
 * card is drawn from them by the Library's own row model
 * (components/library/rowModel `rowView`): the miniature first page is the
 * title and the summary's first two sentences, its green line the first
 * concept found. The words are the sample semester's.
 */
import type { EnrolledCourse } from '@/lib/api';
import type { Document } from '@/lib/types';
import { rowView, type RowView } from '@/components/library/rowModel';
import { THREAD_COURSE_COLOR, THREAD_COURSE_CODE, THREAD_COURSE_ID } from '@/lib/landing/thread';

const MA242: EnrolledCourse = {
  enrollment_id: `${THREAD_COURSE_ID}-enrollment`,
  course_id: THREAD_COURSE_ID,
  course_code: THREAD_COURSE_CODE,
  course_name: 'Linear Algebra',
  school: '',
  department: '',
  color: THREAD_COURSE_COLOR,
  nickname: null,
  node_count: 0,
  enrolled_at: '2027-01-19',
  term: 'Spring 2027',
};

const doc = (
  id: string,
  file_name: string,
  category: Document['category'],
  summary: string,
  concepts: string[],
  page_count: number,
  created_at: string,
): Document => ({
  id,
  user_id: 'sample-student',
  course_id: THREAD_COURSE_ID,
  file_name,
  category,
  summary,
  concept_notes: concepts.map((name) => ({ name, description: '' })),
  page_count,
  created_at,
  processed_at: created_at,
});

export const LIBRARY_DOCS: readonly Document[] = [
  doc(
    'sample-ma242-lecture14',
    'Lecture 14 · Eigenvalues.pdf',
    'lecture_notes',
    'An eigenvector keeps its direction under A; its eigenvalue is the factor it is scaled by. The eigenvalues are the roots of det(A − λI) = 0.',
    ['Eigenvalues', 'Determinants'],
    18,
    '2027-02-24T15:10:00Z',
  ),
  doc(
    'sample-ma242-ps6',
    'Problem set 6.pdf',
    'assignment',
    'Ten problems on determinants and eigenvalues. Due Wednesday, March 3.',
    ['Determinants'],
    4,
    '2027-02-26T18:40:00Z',
  ),
  doc(
    'sample-ma242-lecture13',
    'Lecture 13 · Determinants.pptx',
    'slides',
    'The determinant measures how A scales area and volume. It is zero exactly when A has no inverse.',
    ['Determinants'],
    24,
    '2027-02-22T15:10:00Z',
  ),
  doc(
    'sample-ma242-reading',
    'Strang 6.1 · Introduction to eigenvalues.pdf',
    'reading',
    'Why Ax = λx matters: powers of A, and the trace and determinant as the sum and product of the eigenvalues.',
    ['Eigenvalues'],
    14,
    '2027-02-23T21:05:00Z',
  ),
  doc(
    'sample-ma242-ps5',
    'Problem set 5.pdf',
    'assignment',
    'Eight problems on vector spaces, bases and dimension. Graded: 16 of 20.',
    ['Vector spaces'],
    3,
    '2027-02-19T18:40:00Z',
  ),
  doc(
    'sample-ma242-syllabus',
    'MA 242 syllabus.pdf',
    'syllabus',
    'Problem sets 25%, two midterms 40%, final 35%. Exam 2 is on Tuesday, March 9.',
    ['Vector spaces'],
    6,
    '2027-01-19T14:00:00Z',
  ),
];

const COURSES = new Map([[THREAD_COURSE_ID, MA242]]);

/** Each document's card, as the Library draws it across every course. */
export const LIBRARY_VIEWS: readonly { doc: Document; view: RowView }[] = LIBRARY_DOCS.map((d, index) => ({
  doc: d,
  view: rowView({ doc: d, index, q: '', courses: COURSES, leaving: false, showCourse: true }),
}));
