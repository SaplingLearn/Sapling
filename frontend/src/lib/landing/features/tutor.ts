/**
 * The Tutor card's recording (components/landing-v5/bodies/stage/features/
 * art/tutor): one chat on the sample semester's MA 242, the week before
 * Exam 2, about Eigenvalues, its weakest concept. Fixture data in the
 * shapes the Tutor screen's own components take (the sidebar's courses,
 * plans and chats, the chat panel's turns, the activity trail's rows),
 * never a real account and never fetched.
 *
 * The chat opens on the kit's first exchange (lib/landing/threadSessions,
 * "What is an eigenvalue?"), whose answer says a matrix "never turns" its
 * eigenvector, and the diagonal case; the student then asks how an
 * eigenvalue can be negative.
 * The tutor searches the student's files, answers from the Lecture 14
 * slides (the Exam 2 guide's source for Eigenvalues, lib/landing/guide)
 * and ends on a question; the student answers it and the tutor follows up
 * with another. The tutor writes maths as the app's chat renders it (KaTeX
 * between `$`); the student types plain text.
 */
import type { EnrolledCourse } from '@/lib/api';
import type { Plan, PlanSession } from '@/lib/plans/types';
import type { TutorActivityRow } from '@/lib/tutorActivity';
import { DIAGONAL_EXCHANGE } from '../bodies/stage/sessions';
import { THREAD_SESSIONS } from '../threadSessions';
import { THREAD_CONCEPT, THREAD_COURSE_CODE, THREAD_COURSE_ID } from '../thread';

/** A turn of the chat: who says it and what. */
export interface TutorTurn {
  role: 'user' | 'assistant';
  text: string;
}

/** Already said when the recording starts: the kit's opening exchange and
 *  the stage's diagonal case (lib/landing/bodies/stage/sessions), so the
 *  log opens full, as a chat under way does. */
const KIT = THREAD_SESSIONS.find((s) => s.id === 'expository') ?? THREAD_SESSIONS[0];
export const TUTOR_OPENING: readonly TutorTurn[] = [...KIT.turns.slice(0, 2), ...DIAGONAL_EXCHANGE];

/** What the student types first. */
export const TUTOR_QUESTION = 'How can an eigenvalue be negative if A never turns v?';

/** The tutor's answer from the slides, ending on a question. */
export const TUTOR_REPLY =
  'Never turning means $v$ stays on its own line. A negative $\\lambda$ keeps it on that line but reverses it, so $Av$ points the other way. Your Lecture 14 slides show this with a reflection: $\\lambda = -1$. Try one: where does $A = \\begin{pmatrix} -2 & 0 \\\\ 0 & 1 \\end{pmatrix}$ send $(1, 0)$?';

/** The student's answer. */
export const TUTOR_ANSWER = 'To (-2, 0). Same line, the other way, twice as long.';

/** The tutor's follow-up: right, why, and the next question. */
export const TUTOR_FOLLOW_UP =
  'Exactly: $(1, 0)$ is an eigenvector with $\\lambda = -2$. The sign of $\\lambda$ says which way $v$ points after $A$, and its size how far it stretches. What would $\\lambda = 0$ do to $v$?';

/** The file the tutor's search finds (the Exam 2 guide cites its slides). */
export const TUTOR_SOURCE = 'Lecture 14 slides.pdf';

/** The search's row of the activity trail, in the real tutor's words
 *  (backend services/tutor_activity.py): running while it looks, then what
 *  it found. */
export function tutorSearchRow(done: boolean): TutorActivityRow {
  return done
    ? {
        id: 'search', kind: 'files', status: 'done', label: 'Searched your course files', count: 1, detail: '1 file',
        items: [{ kind: 'material', id: 'ma242-lecture-14', name: TUTOR_SOURCE, detail: null }],
      }
    : { id: 'search', kind: 'files', status: 'running', label: 'Searching your course files', count: null, detail: null, items: [] };
}

/** The chat's title, its course's code and id (the breadcrumb's). */
export const TUTOR_CHAT = { id: 'sample-chat-eigenvalues', title: THREAD_CONCEPT, course: THREAD_COURSE_CODE, courseId: THREAD_COURSE_ID } as const;

const enrolled = (id: string, code: string, name: string, nodes: number, i: number): EnrolledCourse => ({
  enrollment_id: `sample-enrollment-${id}`, course_id: id, course_code: code, course_name: name, school: 'Sapling',
  department: '', color: null, nickname: null, node_count: nodes, enrolled_at: new Date(Date.UTC(2026, 7, 24 + i)).toISOString(),
  term: 'Fall 2026',
});

/** The sample semester's three courses (lib/landing/sampleCourse), their
 *  dots the graph's colours (no colour of their own). */
export const TUTOR_COURSES: EnrolledCourse[] = [
  enrolled('sample-cs112', 'CS 112', 'Data Structures', 9, 0),
  enrolled(THREAD_COURSE_ID, THREAD_COURSE_CODE, 'Linear Algebra', 7, 1),
  enrolled('sample-stat101', 'STAT 101', 'Statistics', 6, 2),
];

const DAY = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/** The plans in progress at `now`: Exam 2 in MA 242, one session done and
 *  Eigenvalues next, and a CS 112 problem set. */
export function tutorPlans(now: number): Plan[] {
  const concept = (course: string, name: string) => `${course}:${name}`;
  const session = (index: number, state: PlanSession['state'], day: number, course: string, names: string[], kind: PlanSession['kind'] = 'learn'): PlanSession => ({
    index, kind, state, date: isoDay(now + day * DAY), concept_ids: names.map((n) => concept(course, n)), check_in: index === 1,
    session_id: state === 'done' ? `sample-plan-session-${course}-${index}` : null,
    finished_at: state === 'done' ? new Date(now + day * DAY).toISOString() : null,
  });
  const plan = (id: string, course: string, kind: Plan['target']['kind'], title: string, due: number, sessions: PlanSession[]): Plan => {
    const ids = [...new Set(sessions.flatMap((s) => s.concept_ids))];
    return {
      id: `sample-plan-${id}`, course_id: course, status: 'active', concept_ids: ids, prerequisite_ids: [], note: '',
      target: { kind, ref_id: `sample-${id}`, title, date: isoDay(now + due * DAY), concept_ids: ids }, sessions,
      readiness_start: {}, readiness_end: null, created_at: new Date(now - 5 * DAY).toISOString(), ended_at: null,
    };
  };
  return [
    plan('exam-2', THREAD_COURSE_ID, 'exam', 'Exam 2', 3, [
      session(1, 'done', -2, THREAD_COURSE_ID, ['Determinants']),
      session(2, 'next', 0, THREAD_COURSE_ID, ['Eigenvalues']),
      session(3, 'upcoming', 1, THREAD_COURSE_ID, ['Diagonalization']),
      session(4, 'upcoming', 2, THREAD_COURSE_ID, ['Determinants', 'Eigenvalues', 'Diagonalization'], 'practice_exam'),
    ]),
    plan('problem-set-7', 'sample-cs112', 'assignment', 'Problem set 7', 4, [
      session(1, 'next', 0, 'sample-cs112', ['Binary trees']),
      session(2, 'upcoming', 2, 'sample-cs112', ['AVL rotations']),
    ]),
  ];
}

/** A chat as the Tutor's sidebar lists it. */
export interface TutorSideChat {
  id: string;
  title: string;
  courseId: string;
  when: string;
}

/** The recent chats at `now`, newest first: this one, then earlier ones. */
export function tutorChats(now: number): TutorSideChat[] {
  const chat = (id: string, title: string, courseId: string, days: number) => ({ id, title, courseId, when: new Date(now - days * DAY).toISOString() });
  return [
    chat(TUTOR_CHAT.id, TUTOR_CHAT.title, THREAD_COURSE_ID, 0),
    chat('sample-chat-sampling', 'Sampling', 'sample-stat101', 1),
    chat('sample-chat-determinants', 'Determinants', THREAD_COURSE_ID, 2),
    chat('sample-chat-recursion', 'Recursion', 'sample-cs112', 4),
  ];
}
