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
 * The rule, as the code enforces it for uploads: a file's text can reach the
 * class (as passages a classmate's tutor may retrieve) only when the
 * classifier calls it `course_material` at confidence >= 0.6
 * (backend/services/chunk_visibility.py:97 MIN_SHARE_CONFIDENCE, :207-214),
 * the deterministic share screen passes it (:215-221) and its uploader has
 * Class intel on (:222, visibility_for). "Unless" states the one necessary
 * condition; the claims and the replay carry the rest. Class patterns are
 * built from quiz and mastery data, not uploads (third claim). Not the FAQ's
 * nouns ("notes", "finished work", "slides") or its "stay yours".
 */
export const GUARDRAILS_STATEMENT = 'Nothing you upload reaches your class unless it’s course material.';

export interface Claim {
  /** What it is about, in a word or two. */
  term: string;
  /** The claim: one sentence. */
  text: string;
}

export const CLAIMS: readonly Claim[] = [
  {
    // backend/services/share_screen.py:320-328 SUBMITTED_WORK
    // "graded_or_submitted" fires on exactly three filled-in markers:
    // "Student name|id|number: x", "Submitted by: x", and
    // "Total|Final|Your|Overall score|grade|mark|points: n/m" (or "n out of
    // m"). Checked with screen_for_sharing: "Student name: Jane Doe",
    // "Student ID: U123", "Total score: 18/20" block; "Name: Jane",
    // "Score: 18/20", "Final grade: 92%" do not, so the claim names the
    // markers, not "a name or a score". A blocked screen is PRIVATE whatever
    // the classifier said (services/chunk_visibility.py:215-221), and the
    // reason is stored and re-checked on every re-index (share_screen.py:
    // 24-28). Code, not a model, so "never".
    term: 'Graded work',
    text: 'A file with a filled-in “Student name” or “Student ID” line, or a score like “Total score: 18/20”, is never shared, whatever the AI makes of it.',
  },
  {
    // backend/services/course_context_service.py:39-48
    // MIN_MISTAKE_CONTRIBUTORS = 3 ("common mistakes", the backend's own
    // name); :385-421 a quiz mistake is counted once per distinct student and
    // kept only when at least three share it; the reader serves only rows
    // stamped at that floor (agents/tools/graph_read.py:458-461). The floor
    // covers mistakes and weak areas only: a struggling concept can come
    // from one student's mastery (:452-458), so the claim says "mistake".
    term: 'Common mistakes',
    text: 'A mistake you make joins your class’s common mistakes only once at least three students have made it.',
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
 * day). The tutor, in Socratic mode (the app's default), will not solve it
 * (`_ACADEMIC_INTEGRITY`, chat_tutor.py:60-73) and points to the same method
 * in the course's own material: it searches the course documents before it
 * explains (chat_tutor.py:86-89, search_course_materials) and names a whole
 * document, as that search returns documents. Lecture 9 and its
 * B = [[2, 1], [1, 2]] (roots 1 and 3) are the thread's (lib/landing/
 * threadSessions, expository). It gives a hint, not a worked answer, until
 * the student has tried, and ends every turn on a question
 * (chat_tutor.py:122-128). A = [[4, 1], [2, 3]] has eigenvalues 2 and 5;
 * the exchange never says them.
 */
export const EXCHANGE: readonly ReplayTurn[] = [
  {
    role: 'user',
    text: 'Can you just give me the eigenvalues for problem 4 on PS\u00a06? A = [[4, 1], [2, 3]]. It’s due tonight.',
  },
  {
    role: 'assistant',
    text: 'That one is graded, so I won’t solve it. Lecture 9 uses the same method on $B = \\left(\\begin{smallmatrix} 2 & 1 \\\\ 1 & 2 \\end{smallmatrix}\\right)$: set $\\det(B - \\lambda I) = 0.$ What equation does that give you for $A$?',
  },
  { role: 'user', text: '(4 − λ)(3 − λ) − 2 = 0' },
  {
    role: 'assistant',
    text: 'That’s it. In Lecture 9, $B$’s roots are $1$ and $3,$ and they add up to its diagonal, $2 + 2.$ What should your two roots add up to?',
  },
];

/** Said on arrival: the student's request. */
export const EXCHANGE_OPENING = 1;

/** The title row's label (and, in a narrow frame, its short form), and the
 *  switched-off composer. */
export const REPLAY_NOTE = 'Replay of a sample session';
export const REPLAY_NOTE_SHORT = 'Sample replay';
export const COMPOSER_NOTE = 'A replay, not live';
