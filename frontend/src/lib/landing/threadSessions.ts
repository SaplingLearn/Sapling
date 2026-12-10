/**
 * The tutor's three ways of teaching (the Tutor screen's own modes and their
 * names), each with one recorded session on the thread concept, Eigenvalues
 * in MA 242 (./thread). The landing replays them into the app's chat panel
 * (lib/landing/replay), always as a replay: the visitor never gets a
 * scripted answer to something they typed.
 *
 * Each session opens with all but its last exchange already said
 * (`opening`), so a reader arriving at the panel meets a conversation, not
 * an empty log, and only the last exchange plays. The tutor writes maths the
 * way the app's chat renders it (KaTeX between `$`); the student types plain
 * text, as a student does. Where the tutor names a source it names a whole
 * document, as the tutor's course-material search returns documents (file
 * name, summary, concept notes), never a page or a slide.
 */
import type { ReplayTurn } from './replay';
import { THREAD_CONCEPT, THREAD_CONCEPT_ID, THREAD_COURSE_CODE } from './thread';

export type ThreadMode = 'socratic' | 'expository' | 'teachback';

export interface ThreadSession {
  id: ThreadMode;
  /** The mode's name, spelled as the app spells it. */
  name: string;
  /** The graph node the session is about. */
  conceptId: string;
  /** Turns already said when the panel arrives: the first exchange. */
  opening: number;
  turns: ReplayTurn[];
}

/** The panel's title row: the concept and its course, as the Tutor screen
 *  shows them. */
export const THREAD_TOPIC = { topic: THREAD_CONCEPT, course: THREAD_COURSE_CODE } as const;

export const THREAD_SESSIONS: readonly ThreadSession[] = [
  {
    id: 'socratic', name: 'Socratic', conceptId: THREAD_CONCEPT_ID, opening: 3,
    turns: [
      { role: 'assistant', text: 'Take $A = \\begin{pmatrix} 2 & 0 \\\\ 0 & 3 \\end{pmatrix}$. What does $A$ do to the vector $(1, 0)$?' },
      { role: 'user', text: 'It sends it to (2, 0).' },
      { role: 'assistant', text: 'Same direction, twice as long. Which number belongs to $(1, 0)$ here, and what makes that vector special?' },
      { role: 'user', text: '2, because A only stretches it. Is that an eigenvalue?' },
      { role: 'assistant', text: 'It is: $\\lambda = 2$, with $(1, 0)$ as its eigenvector. You found the definition yourself: $Av = \\lambda v$.' },
    ],
  },
  {
    id: 'expository', name: 'Expository', conceptId: THREAD_CONCEPT_ID, opening: 2,
    turns: [
      { role: 'user', text: 'What is an eigenvalue?' },
      { role: 'assistant', text: 'A number $\\lambda$ for which some non-zero vector $v$ has $Av = \\lambda v$. The matrix only stretches $v$, by the factor $\\lambda$, and never turns it.' },
      { role: 'user', text: 'How do I find them?' },
      { role: 'assistant', text: 'Solve $\\det(A - \\lambda I) = 0$. For $A = \\begin{pmatrix} 2 & 1 \\\\ 1 & 2 \\end{pmatrix}$ that is $(2 - \\lambda)^2 - 1 = 0$, so $\\lambda = 1$ or $\\lambda = 3$. Your Lecture 9 notes use the same method.' },
    ],
  },
  {
    id: 'teachback', name: 'Teach-back', conceptId: THREAD_CONCEPT_ID, opening: 3,
    turns: [
      { role: 'assistant', text: 'Teach me eigenvalues as if I have never met one. I will stop you where it breaks down.' },
      { role: 'user', text: 'An eigenvalue is how much a matrix stretches a vector.' },
      { role: 'assistant', text: 'Any vector? Try $A = \\begin{pmatrix} 0 & -1 \\\\ 1 & 0 \\end{pmatrix}$ on $(1, 0)$. What happens to it?' },
      { role: 'user', text: 'It turns it to (0, 1). So only vectors that keep their direction count.' },
      { role: 'assistant', text: 'Yes. An eigenvalue belongs to a direction the matrix leaves alone. That was the gap, and now it is closed.' },
    ],
  },
];
