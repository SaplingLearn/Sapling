/**
 * "How it starts" (stage slot `start`, variant b): one sample student's
 * first upload for MA 242, the sample semester's course, replayed on the
 * app's own upload rows (components/DocumentUploadModal) and then drawn as
 * that course's map (components/graph/KnowledgeGraph). Fixture data, never
 * a real account.
 *
 * Honest by construction:
 *   - every progress line is one the backend's upload stream really sends
 *     (backend/services/documents/stream.py, services/document_pipeline.py),
 *     in its order; a replay shows a subset, as the modal does when the
 *     stream outruns a paint;
 *   - an upload's concepts start at mastery 0 (services/documents/
 *     persistence.py: `initial_mastery: 0.0`), so the new map is every
 *     concept unexplored: only a submitted quiz moves one.
 */
import type { GraphEdge, GraphNode } from '@/lib/data';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';

/** The course the files are filed under, as the modal's course select
 *  receives it. */
export const START_COURSE = { course_id: 'sample-ma242', course_code: 'MA 242', course_name: 'Linear Algebra' } as const;

export interface StartFile {
  /** As the student's own file is named. */
  name: string;
  /** Bytes. */
  size: number;
  /** The category the classifier picks (the modal's Category select). */
  category: 'syllabus' | 'slides' | 'lecture_notes';
  /** The stream's progress lines, in order, as the row shows them. */
  progress: readonly string[];
  /** The summary's abstract, as the row shows it once processed. */
  summary: string;
  /** The concepts it pulled out (the row shows the first four). */
  concepts: readonly string[];
}

/** The modal's own first line, set when an upload starts. */
const STARTING = 'Starting upload…';
const RECEIVED = 'Document received. Processing...';
const CLASSIFYING = 'Classifying document...';
const MERGING = 'Merging concepts into the course graph...';

export const START_FILES: readonly StartFile[] = [
  {
    name: 'MA 242 syllabus.pdf',
    size: 412_000,
    category: 'syllabus',
    progress: [
      STARTING,
      RECEIVED,
      CLASSIFYING,
      'Classified as syllabus.',
      'Extracting summary, concepts and syllabus in parallel...',
      'Extracted 7 concept(s).',
      MERGING,
    ],
    summary: 'Linear Algebra over fourteen weeks, from vectors to diagonalization, with two exams and a final.',
    concepts: ['Vectors', 'Matrices', 'Vector spaces', 'Determinants', 'Orthogonality', 'Eigenvalues', 'Diagonalization'],
  },
  {
    name: 'Lecture 9 - Eigenvalues.pptx',
    size: 3_800_000,
    category: 'slides',
    progress: [STARTING, RECEIVED, CLASSIFYING, 'Classified as slides.', 'Extracting summary, concepts in parallel...', MERGING],
    summary: 'Eigenvalues and eigenvectors: solving det(A − λI) = 0, and what λ says about how A scales a vector.',
    concepts: ['Eigenvalues', 'Determinants'],
  },
  {
    name: 'Week 5 notes.docx',
    size: 96_000,
    category: 'lecture_notes',
    progress: [STARTING, RECEIVED, CLASSIFYING, 'Extracting summary, concepts in parallel...', MERGING],
    summary: 'Determinants by cofactor expansion, and why a matrix is invertible exactly when its determinant is not zero.',
    concepts: ['Determinants', 'Matrices'],
  },
];

/** The new map: MA 242's hub and concepts as the sample semester draws
 *  them, every concept unexplored (mastery 0), hub first, then the
 *  concepts in syllabus order (the order they appear in). */
export function startGraph(): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const nodes = SAMPLE_GRAPH.nodes
    .filter((n) => n.course_id === START_COURSE.course_id)
    .map((n): GraphNode => (n.is_subject_root ? n : { ...n, mastery_score: 0, mastery_tier: 'unexplored' }));
  const ids = new Set(nodes.map((n) => n.id));
  return { nodes, edges: SAMPLE_GRAPH.edges.filter((e) => ids.has(e.source) && ids.has(e.target)) };
}

/** How many concepts the map has (the syllabus' seven). */
export const START_CONCEPT_COUNT = START_FILES[0].concepts.length;
