/**
 * The Thread body's tutor sessions (bodies/thread/ThreadTutor): the
 * landing's three recorded sessions on Eigenvalues (lib/landing/
 * threadSessions), each with the turns the tutor wrote after searching the
 * student's course materials marked. While the tutor "thinks" before such a
 * turn, the chat panel shows what the app shows then: the stream's
 * `search_course_materials` step, "Searching your course materials…"
 * (components/chat/ChatPanel `tutorStepLabel`, from the progress events
 * Learn.tsx passes it).
 *
 * The tutor is told to search a student's course materials before it
 * explains a topic from their course (backend agents/chat_tutor.py), and
 * the search returns whole documents, so a reply that leans on them names a
 * document ("your Lecture 9 notes"), never a page or a slide. The Socratic
 * session's last reply names its source here, so the step label has
 * something to point at; Teach-back's last reply only answers the student's
 * own explanation, so it is written without a search.
 */
import { THREAD_SESSIONS, type ThreadMode, type ThreadSession } from '@/lib/landing/threadSessions';

export interface ThreadTutorSession extends ThreadSession {
  /** Turns the tutor wrote after searching the course materials. */
  searched: readonly number[];
}

/** The Socratic session's last reply, with the source it was written from. */
export const SOCRATIC_LAST = 'It is: $\\lambda = 2$, with $(1, 0)$ as its eigenvector. You found the definition yourself: $Av = \\lambda v$, as your Lecture 9 notes put it.';

const SEARCHED: Readonly<Record<ThreadMode, readonly number[]>> = {
  socratic: [4],
  expository: [3],
  teachback: [],
};

export const THREAD_TUTOR_SESSIONS: readonly ThreadTutorSession[] = THREAD_SESSIONS.map((s) => ({
  ...s,
  turns: s.id === 'socratic' ? s.turns.map((t, i) => (i === s.turns.length - 1 ? { ...t, text: SOCRATIC_LAST } : t)) : s.turns,
  searched: SEARCHED[s.id],
}));
