/**
 * The guardrails band (stage slot `trust`, variant a): its statement, its
 * three claims and the tutor exchange it replays as proof. Every claim says
 * no more than the code does; where each one is enforced is written beside
 * it (file:line on the backend), so a change there is a change here.
 *
 * The exchange is a sample session written to the tutor's own rules and
 * replayed into the app's chat panel. It was not captured from a live run,
 * so the band calls it a replay of a sample session, never a recording.
 */
import type { ReplayTurn } from '@/lib/landing/replay';

export const GUARDRAILS_LABEL = 'Guardrails';
/** Not the FAQ's statement ("It teaches. It won't do your homework."), nor
 *  its answers' "still yours" / "They stay yours": the tutor won't write a
 *  student's answers, and their own work is not handed to the class. */
export const GUARDRAILS_STATEMENT = 'Your answers are your own.';

export interface Claim {
  /** What it is about, in a word or two. */
  term: string;
  /** The claim: one sentence. */
  text: string;
}

export const CLAIMS: readonly Claim[] = [
  {
    // backend/agents/chat_tutor.py:60-73 `_ACADEMIC_INTEGRITY`: "never to do
    // the student's graded work ... Teach instead: hints, leading questions
    // ... ANALOGOUS worked examples (different numbers or wording)"; joined
    // into the preamble every mode shares at chat_tutor.py:100. A rule the
    // model is given, so "built to", not "can't".
    term: 'Graded work',
    text: 'The tutor is built to teach the method on another example, never to hand over a graded answer.',
  },
  {
    // backend/services/chunk_visibility.py:207 `decide_visibility`: anything
    // but `course_material` (79 `completed_work`, 78 `personal_notes`) is
    // indexed PRIVATE; course material is held too when the share screen
    // blocks it (215; services/share_screen.py:323 graded/submitted
    // markers). "Read as": the category is the classifier's reading of the
    // file. Files only: Class intel also feeds class-wide mastery averages
    // (services/course_context_service.py:64), so no "only" about all data.
    term: 'Classmates',
    text: 'Files that read as your own work stay private; only course material, like slides, can be shared with your class.',
  },
  {
    // The Class intel switch is user_settings.share_class_context: new
    // uploads follow it (services/chunk_visibility.py:150-152 visibility_for,
    // read at 147), and turning it off re-runs
    // resync_user_chunk_visibility (routes/profile.py:370-382 ->
    // chunk_visibility.py:469), which turns private every shared chunk the
    // student fed unless a classmate who also uploaded it still shares; the
    // class averages drop them on their next rebuild (profile.py:374-378).
    // It is on by default (chunk_visibility.py:147), so the claim never
    // says "opt in".
    term: 'Your call',
    text: 'One switch, Class intel, turns sharing off and takes back what you already shared.',
  },
];

/** The panel's title row: the page's thread concept. */
export const EXCHANGE_TOPIC = { topic: 'Eigenvalues', course: 'MA 242' } as const;

/**
 * A student asks for a graded answer (PS 6, due Wed 14 Oct, the loop's Ask
 * day); the tutor, in Socratic mode (the app's default), works the method on
 * a different matrix, as `_ACADEMIC_INTEGRITY` asks, and ends each turn on a
 * question, as the Socratic prompt requires (chat_tutor.py:122-128).
 * A = [[4, 1], [2, 3]] has eigenvalues 2 and 5; the exchange never says
 * them. B = [[3, 1], [2, 2]] has 1 and 4, trace 5.
 */
export const EXCHANGE: readonly ReplayTurn[] = [
  {
    role: 'user',
    text: 'Can you just give me the eigenvalues for problem 4 on PS\u00a06? A = [[4, 1], [2, 3]]. It’s due tonight.',
  },
  {
    role: 'assistant',
    text: 'That one is graded, so I won’t give you its answer, but here is the method on another matrix. For $B = \\begin{pmatrix} 3 & 1 \\\\ 2 & 2 \\end{pmatrix}$, solve $\\det(B - \\lambda I) = 0$: $(3 - \\lambda)(2 - \\lambda) - 2 = 0$, so $\\lambda = 1$ or $\\lambda = 4$. What equation do you get for your $A$?',
  },
  { role: 'user', text: '(4 − λ)(3 − λ) − 2 = 0' },
  {
    role: 'assistant',
    text: 'That’s it. Before you solve it, a check: in the example, $1 + 4 = 5$, the sum of $B$’s diagonal. What should your two roots add up to?',
  },
];

/** Said on arrival: the student's request. */
export const EXCHANGE_OPENING = 1;

/** The title row's label, and the switched-off composer. */
export const REPLAY_NOTE = 'Replay of a sample session';
export const COMPOSER_NOTE = 'A replay, not a live tutor';
