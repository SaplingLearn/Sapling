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
/**
 * What the class gets from a student, and what it never does. The FAQ under
 * the band ("It teaches. It won't do your homework.") owns the tutor's
 * integrity in words; here the replay shows it, and the copy owns what the
 * FAQ does not prove: what crosses from one student to the class. "Answers"
 * joins the two: the tutor hands none out, and a student's are not handed to
 * the class. Not the FAQ's "still yours" / "They stay yours".
 */
export const GUARDRAILS_STATEMENT = 'Your class gets the slides, not your answers.';

export interface Claim {
  /** What it is about, in a word or two. */
  term: string;
  /** The claim: one sentence. */
  text: string;
}

export const CLAIMS: readonly Claim[] = [
  {
    // backend/services/share_screen.py:320-328 SUBMITTED_WORK
    // "graded_or_submitted": a filled-in "Student name/ID/number:",
    // "Submitted by:" or "Total/Final/Your/Overall score|grade|mark|points:
    // n/m" line. A blocked screen is PRIVATE whatever the classifier said
    // (services/chunk_visibility.py:215-221), and the reason is stored and
    // re-checked on every re-index (share_screen.py:24-28). Code, not a
    // model, so "never".
    term: 'Graded work',
    text: 'A file with a filled-in name, student ID or score line is never shared, whatever the AI makes of it.',
  },
  {
    // backend/services/course_context_service.py:39-48
    // MIN_MISTAKE_CONTRIBUTORS = 3; :385-421 a mistake or weak area is
    // counted once per distinct student and kept only when at least three
    // share it; the reader serves only rows stamped at that floor
    // (agents/tools/graph_read.py:458-461). "Common gaps" is the switch's
    // own tooltip word (components/chat/SharedContextToggle.tsx:124-129).
    term: 'Common gaps',
    text: 'A mistake joins your class’s common gaps only once at least three students have made it.',
  },
  {
    // The Class intel switch is user_settings.share_class_context, on unless
    // set to false (services/chunk_visibility.py:147,
    // course_context_service.py:70-87). It covers files (new uploads follow
    // it, chunk_visibility.py:150-152) and the class patterns (the
    // aggregates read only opted-in students, course_context_service.py:64-87,
    // :245-249). Switching it off (routes/profile.py:363-382) rebuilds the
    // class patterns at once without the student and runs
    // resync_user_chunk_visibility (chunk_visibility.py:469-500), which turns
    // private each shared chunk the student fed unless a classmate who
    // uploaded the same text still shares. So "withdrawn", not "deleted".
    term: 'Your call',
    text: 'Class intel is on by default; switch it off and your files and your part in the class patterns are withdrawn.',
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
    text: 'That one is graded, so I won’t give you its answer, but here is the method on another matrix. For $B = \\begin{pmatrix} 3 & 1 \\\\ 2 & 2 \\end{pmatrix},$ set $\\det(B - \\lambda I) = 0.$ That is $(3 - \\lambda)(2 - \\lambda) - 2 = 0,$ so $\\lambda = 1$ or $\\lambda = 4.$ What equation do you get for your $A$?',
  },
  { role: 'user', text: '(4 − λ)(3 − λ) − 2 = 0' },
  {
    role: 'assistant',
    text: 'That’s it. Before you solve it, a check: in the example, $1 + 4 = 5,$ the sum of $B$’s diagonal. What should your two roots add up to?',
  },
];

/** Said on arrival: the student's request. */
export const EXCHANGE_OPENING = 1;

/** The title row's label (and, in a narrow frame, its short form), and the
 *  switched-off composer. */
export const REPLAY_NOTE = 'Replay of a sample session';
export const REPLAY_NOTE_SHORT = 'Sample replay';
export const COMPOSER_NOTE = 'A replay, not live';
