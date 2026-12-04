/**
 * "How it starts" (stage slot `start`, variant b): one sample student's
 * first upload, the MA 242 syllabus, replayed on the app's own upload modal
 * parts (components/DocumentUploadModal) and then drawn as that course's map
 * (components/graph/KnowledgeGraph). Fixture data, never a real account.
 *
 * Honest by construction (backend paths from the repo root):
 *   - this is a shortened replay: the row shows four of the lines the
 *     backend's stream really sends, in its order
 *     (backend/services/documents/stream.py:64-67, services/
 *     document_pipeline.py:50-67), each held long enough to read; the
 *     real row also shows "Starting upload…", "Classifying document...",
 *     "Extracted 7 concept(s).", "Merged 7 concept(s)." and "Processing
 *     complete.";
 *   - the concepts arrive importance first (agents/concept_extraction.py:47)
 *     and the row shows the first four;
 *   - an upload merges concept NODES only, at mastery 0 (agents/tools/
 *     graph.py:215-216); the graph read adds one spoke from the course's hub
 *     to each concept and sets the hub to their average
 *     (services/graph_service.py:470-496). So the new map is a hub, its
 *     spokes and every concept unexplored: no links between concepts, which
 *     only later study adds.
 */
import type { GraphEdge, GraphNode } from '@/lib/data';
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';

/** The course the file is filed under, as the modal's course select
 *  receives it. */
export const START_COURSE = { course_id: 'sample-ma242', course_code: 'MA 242', course_name: 'Linear Algebra' } as const;

export interface StartFile {
  /** As the student's own file is named (short: the row's Course select
   *  already says MA 242, and a phone's row has room for no more). */
  name: string;
  /** Bytes. */
  size: number;
  /** The category the classifier picks (the row's Category select). */
  category: 'syllabus';
  /** The lines the row shows while it uploads, in order, each with how long
   *  it stays up in the replay (ms; the parallel extraction, the models'
   *  step, longest). */
  progress: readonly (readonly [line: string, ms: number])[];
  /** The summary's abstract, as the row shows it once processed. */
  summary: string;
  /** The concepts it pulled out, importance first. */
  concepts: readonly string[];
}

export const START_FILE: StartFile = {
  name: 'Syllabus.pdf',
  size: 412_000,
  category: 'syllabus',
  progress: [
    ['Document received. Processing...', 560],
    ['Classified as syllabus.', 560],
    ['Extracting summary, concepts and syllabus in parallel...', 640],
    ['Merging concepts into the course graph...', 560],
  ],
  summary: 'Linear Algebra over fourteen weeks, from vectors to diagonalization, with two exams and a final.',
  concepts: ['Vectors', 'Matrices', 'Eigenvalues', 'Determinants', 'Vector spaces', 'Orthogonality', 'Diagonalization'],
};

/** The new map: MA 242's hub and the syllabus' concepts, every concept
 *  unexplored (mastery 0) and the hub their average (0), joined by the
 *  hub's spokes only. Hub first, then the concepts as the row lists them. */
export function startGraph(): { nodes: GraphNode[]; edges: GraphEdge[] } {
  const rank = (n: GraphNode) => (n.is_subject_root ? -1 : START_FILE.concepts.indexOf(n.name));
  const nodes = SAMPLE_GRAPH.nodes
    .filter((n) => n.course_id === START_COURSE.course_id)
    .sort((a, b) => rank(a) - rank(b))
    .map((n): GraphNode => ({ ...n, mastery_score: 0, ...(n.is_subject_root ? {} : { mastery_tier: 'unexplored' as const }) }));
  const root = nodes.find((n) => n.is_subject_root);
  return {
    nodes,
    edges: SAMPLE_GRAPH.edges.filter((e) => e.source === root?.id && e.relationship_type === 'related'),
  };
}

/** How many concepts the map has (the syllabus' seven). */
export const START_CONCEPT_COUNT = START_FILE.concepts.length;
