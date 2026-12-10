/**
 * The recorded tutor session the stage body replays at Ask (components/
 * landing-v5/bodies/stage/StageTutor): the kit's Expository one (lib/landing/
 * threadSessions), a question longer. The app's tutor has no modes to switch
 * between any more, so the stage replays this one session alone. The stage's
 * frame is a fixed box as tall as the window allows, and two exchanges left
 * a third of its log empty; the student's middle question (the diagonal
 * case, the one the quiz's first questions turn on) fills it with the same
 * session's kind of turn. Its last reply, the one that plays, is the kit's,
 * still naming the student's Lecture 9 notes, so the panel still shows the
 * search the real tutor shows before it answers.
 */
import type { ReplayTurn } from '@/lib/landing/replay';
import { THREAD_SESSIONS, type ThreadSession } from '@/lib/landing/threadSessions';

/** The diagonal case, asked between "What is an eigenvalue?" and "How do I
 *  find them?". The tutor writes maths as the app's chat renders it. */
export const DIAGONAL_EXCHANGE: readonly ReplayTurn[] = [
  { role: 'user', text: 'So a diagonal matrix just has its diagonal as eigenvalues?' },
  {
    role: 'assistant',
    text: 'Yes. $\\begin{pmatrix} 2 & 0 \\\\ 0 & 3 \\end{pmatrix}$ stretches $(1, 0)$ by $2$ and $(0, 1)$ by $3$, so its eigenvalues are $2$ and $3$. A matrix that is not diagonal needs a method.',
  },
];

function longer(session: ThreadSession): ThreadSession {
  if (session.id !== 'expository') return session;
  // The kit's opening exchange, the diagonal case, then its last exchange.
  const turns = [...session.turns.slice(0, 2), ...DIAGONAL_EXCHANGE, ...session.turns.slice(2)];
  return { ...session, opening: session.opening + DIAGONAL_EXCHANGE.length, turns };
}

export const STAGE_SESSION: ThreadSession = longer(THREAD_SESSIONS.find((s) => s.id === 'expository') ?? THREAD_SESSIONS[0]);
