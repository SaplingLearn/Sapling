/**
 * The sample semester as phones draw it: each course flat, on its own card,
 * instead of the 3D constellation. Names, scores and links come from the
 * sample graph (lib/landing/sampleCourse); this file only says where each
 * concept sits in a card's drawing box (0..1 across and down).
 */
import { SAMPLE_GRAPH } from '@/lib/landing/sampleCourse';
import { THREAD_COURSE_ID } from '@/lib/landing/thread';
import { tierFor, type MasteryTier } from '@/lib/graph/nodeStyle';

type Spot = readonly [x: number, y: number];

/** Each course's hub and concepts, laid out by hand so no label meets
 *  another at a phone card's width. */
const SPOTS: Record<string, { hub: Spot; at: Record<string, Spot> }> = {
  'sample-ma242': {
    hub: [0.47, 0.44],
    at: {
      Vectors: [0.16, 0.18], Matrices: [0.5, 0.1], 'Vector spaces': [0.17, 0.6],
      Determinants: [0.8, 0.24], Orthogonality: [0.3, 0.88], Eigenvalues: [0.68, 0.62],
      Diagonalization: [0.8, 0.9],
    },
  },
  'sample-cs112': {
    hub: [0.56, 0.34],
    at: {
      'Big-O': [0.14, 0.16], Arrays: [0.42, 0.08], 'Linked lists': [0.8, 0.14],
      Recursion: [0.15, 0.5], Sorting: [0.4, 0.62], Hashing: [0.86, 0.46],
      'Binary trees': [0.62, 0.78], 'AVL rotations': [0.84, 0.92], Graphs: [0.24, 0.9],
    },
  },
  'sample-stat101': {
    hub: [0.36, 0.46],
    at: {
      Probability: [0.17, 0.16], 'Random variables': [0.56, 0.14], 'Normal distribution': [0.8, 0.4],
      Sampling: [0.6, 0.66], 'Confidence intervals': [0.24, 0.86], 'Hypothesis testing': [0.8, 0.9],
    },
  },
};

export interface PhoneConcept {
  id: string;
  name: string;
  mastery: number;
  x: number;
  y: number;
}

export interface PhoneCourse {
  id: string;
  code: string;
  title: string;
  color: string;
  hub: Spot;
  concepts: PhoneConcept[];
  /** Prerequisite links, as concept ids (from, to). */
  links: [string, string][];
  counts: Record<MasteryTier, number>;
}

/** The legend's order and words (a phone card says "Not started" for the
 *  app's unexplored tier: the plain word for a topic you haven't begun). */
export const LEGEND: readonly { tier: MasteryTier; label: string }[] = [
  { tier: 'mastered', label: 'Mastered' },
  { tier: 'learning', label: 'Learning' },
  { tier: 'struggling', label: 'Struggling' },
  { tier: 'unexplored', label: 'Not started' },
];

function course(id: string): PhoneCourse {
  const spots = SPOTS[id];
  const root = SAMPLE_GRAPH.nodes.find((n) => n.is_subject_root && n.course_id === id);
  if (!root || !spots) throw new Error(`The phone map has no course ${id}`);
  const [code, title] = root.name.split(' - ');
  const counts: Record<MasteryTier, number> = { mastered: 0, learning: 0, struggling: 0, unexplored: 0 };
  const concepts = SAMPLE_GRAPH.nodes
    .filter((n) => !n.is_subject_root && n.course_id === id)
    .map((n) => {
      const spot = spots.at[n.name];
      if (!spot) throw new Error(`The phone map has no place for ${n.name}`);
      const mastery = n.mastery_score ?? 0;
      counts[tierFor(mastery)] += 1;
      return { id: n.id, name: n.name, mastery, x: spot[0], y: spot[1] };
    });
  const ids = new Set(concepts.map((c) => c.id));
  const links = SAMPLE_GRAPH.edges
    .filter((e) => e.relationship_type === 'prerequisite' && ids.has(e.source) && ids.has(e.target))
    .map((e): [string, string] => [e.source, e.target]);
  return { id, code, title, color: root.color ?? '', hub: spots.hub, concepts, links, counts };
}

/** A course's weakest concept the student has started: the one its map
 *  rings (MA 242's is Eigenvalues, the concept the steps follow). */
export function weakestOf(course: PhoneCourse): PhoneConcept {
  const started = course.concepts.filter((c) => c.mastery > 0);
  return started.reduce((a, b) => (b.mastery < a.mastery ? b : a), started[0] ?? course.concepts[0]);
}

/** The thread's course first (the one the steps below follow), then the rest. */
export const PHONE_COURSES: readonly PhoneCourse[] = [THREAD_COURSE_ID, 'sample-cs112', 'sample-stat101'].map(course);

export const THREAD_PHONE_COURSE = PHONE_COURSES[0];
