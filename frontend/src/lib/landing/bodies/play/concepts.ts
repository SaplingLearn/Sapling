/**
 * The concepts the 'play' workspace can teach and quiz: one per course of the
 * sample semester (sampleCourse), each with one recorded tutor session (in a
 * different mode of the three, so the three modes show across them) and a
 * bank of quiz questions. Every other concept on the graph can be picked,
 * and says honestly that its sessions need the student's own materials.
 *
 * Every id is a graph node id, read off the sample semester, so the graph,
 * the panel and the quiz name the same concept.
 */
import type { GraphNode } from '@/lib/data';
import type { QuizQuestion } from '../roundOneQuiz';
import type { ReplayTurn } from '../../replay';
import { SAMPLE_GRAPH, SAMPLE_SESSIONS } from '../../sampleCourse';
import { THREAD_CONCEPT_ID } from '../../thread';
import { THREAD_SESSIONS } from '../../threadSessions';
import { AVL_QUESTIONS, EIGEN_QUESTIONS, SAMPLING_QUESTIONS, SAMPLING_TURNS } from './content';

export interface PlaySession {
  /** The mode's name, as the Tutor screen spells it. */
  mode: string;
  /** Turns already said when the panel arrives: the first exchange. */
  opening: number;
  turns: readonly ReplayTurn[];
}

export interface PlayConcept {
  /** The graph node's id. */
  id: string;
  name: string;
  courseId: string;
  courseCode: string;
  courseTitle: string;
  courseColor: string;
  /** Where the sample semester has it (0..1). */
  startMastery: number;
  session: PlaySession;
  questions: readonly QuizQuestion[];
}

const NODES = new Map(SAMPLE_GRAPH.nodes.map((n) => [n.id, n]));

export function nodeOf(id: string): GraphNode {
  const node = NODES.get(id);
  if (!node) throw new Error(`The sample semester has no ${id}`);
  return node;
}

/** Every node of one course, its hub included: what the workspace frames
 *  when it zooms to that course. */
export function courseNodeIds(courseId: string): ReadonlySet<string> {
  return new Set(SAMPLE_GRAPH.nodes.filter((n) => n.course_id === courseId).map((n) => n.id));
}

/** A course's code and title, from its hub ("MA 242 - Linear Algebra"). */
export function courseOf(courseId: string): { code: string; title: string } {
  const [code, title = ''] = nodeOf(`subject_root__${courseId}`).name.split(' - ');
  return { code, title };
}

function concept(id: string, session: PlaySession, questions: readonly QuizQuestion[]): PlayConcept {
  const node = nodeOf(id);
  const courseId = node.course_id;
  const { code, title } = courseOf(courseId);
  return {
    id, name: node.name, courseId, courseCode: code, courseTitle: title, courseColor: node.color,
    startMastery: node.mastery_score, session, questions,
  };
}

/**
 * A turn's text with the stop, comma or question mark that follows inline
 * math moved inside it: the browser may break a line between rendered math
 * and the mark after it, which left "$Av = \lambda v$." ending a phone's
 * line with a lone full stop. The words are the recording's, unchanged.
 */
export const keepMarkWithMath = (text: string): string =>
  text.replace(/\$([^$]+)\$([.,?])(?=\s|$)/g, (_, math: string, mark: string) => `$${math}${mark}$`);

const sessionOf = (turns: readonly ReplayTurn[] | undefined, mode: string): PlaySession => {
  if (!turns) throw new Error(`No recorded ${mode} session`);
  return { mode, opening: 2, turns: turns.map((t) => ({ ...t, text: keepMarkWithMath(t.text) })) };
};

export const PLAY_CONCEPTS: readonly PlayConcept[] = [
  concept(THREAD_CONCEPT_ID, sessionOf(THREAD_SESSIONS.find((s) => s.id === 'socratic')?.turns, 'Socratic'), EIGEN_QUESTIONS),
  concept('sample-cs112:AVL rotations', sessionOf(SAMPLE_SESSIONS.find((s) => s.id === 'teachback')?.turns, 'Teach-back'), AVL_QUESTIONS),
  concept('sample-stat101:Sampling', sessionOf(SAMPLING_TURNS, 'Expository'), SAMPLING_QUESTIONS),
];

/** The concept the workspace opens on: Eigenvalues, struggling. */
export const DEFAULT_CONCEPT = PLAY_CONCEPTS[0];

export const playConcept = (id: string): PlayConcept | undefined => PLAY_CONCEPTS.find((c) => c.id === id);

/** Concepts on the graph (hubs aside), and how many have no recording. */
export const GRAPH_CONCEPT_COUNT = SAMPLE_GRAPH.nodes.filter((n) => !n.is_subject_root).length;
export const UNRECORDED_COUNT = GRAPH_CONCEPT_COUNT - PLAY_CONCEPTS.length;

/** What a concept builds on and what builds on it, by name, from the graph's
 *  prerequisite edges. */
export function neighboursOf(id: string): { buildsOn: string[]; leadsTo: string[] } {
  const prereq = SAMPLE_GRAPH.edges.filter((e) => e.relationship_type === 'prerequisite');
  return {
    buildsOn: prereq.filter((e) => e.target === id).map((e) => nodeOf(e.source).name),
    leadsTo: prereq.filter((e) => e.source === id).map((e) => nodeOf(e.target).name),
  };
}
