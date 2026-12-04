/**
 * The guardrails band (stage slot `trust`, variant a): its statement, its
 * three claims and the tutor exchange it replays as proof. Every claim says
 * no more than the code does; where each one is enforced is written beside
 * it, so a change there is a change here.
 *
 * The exchange is an example written to the tutor's own rules, replayed into
 * the app's chat panel and labelled as a replay: it was not captured from a
 * live run, so the band never calls it a recording.
 */
import type { ReplayTurn } from '@/lib/landing/replay';

export const GUARDRAILS_LABEL = 'Guardrails';
/** Not the FAQ's statement ("It teaches. It won't do your homework."), which
 *  stands a section below on the same page. */
export const GUARDRAILS_STATEMENT = 'Your work stays yours.';

export interface Claim {
  /** The fear it answers, in a word or two. */
  term: string;
  /** The claim: one sentence. */
  text: string;
}

export const CLAIMS: readonly Claim[] = [
  {
    // backend/agents/chat_tutor.py: _ACADEMIC_INTEGRITY ("never to do the
    // student's graded work … Teach instead: hints, leading questions …
    // ANALOGOUS worked examples"), in the preamble every mode shares; the
    // learning loop's tutor (agents/loop_tutor.py) carries the same rule.
    // A rule the model is given, so "built to", not "can't".
    term: 'Homework',
    text: 'The tutor is built to teach you the method, never to hand over a graded answer.',
  },
  {
    // backend/services/chunk_visibility.py decide_visibility: a file joins
    // the class's shared pool only when the classifier calls it
    // course_material, the deterministic share screen passes it, AND its
    // uploader's share_class_context is on ("Class intel", the
    // SharedContextToggle). Notes and graded work are not claimed private
    // outright: that rests on the classifier's reading of the file.
    term: 'Sharing',
    text: 'Only course material, like slides, is shared with your class, and only while Class intel is on.',
  },
  {
    // backend/services/encryption.py ENCRYPTED_COLUMNS: messages.content,
    // notes.title/body, documents.extracted_text/summary/concept_notes and
    // course_chunks.chunk_text are sealed with AES-256-GCM. File names are
    // not, so the claim is the text of the files.
    term: 'Storage',
    text: 'Your chats, your notes and the text of your files are stored encrypted.',
  },
];

/** The panel's title row: the page's thread concept. */
export const EXCHANGE_TOPIC = { topic: 'Eigenvalues', course: 'MA 242' } as const;

/**
 * A student asks for a graded answer; the tutor, in Socratic mode (the
 * app's default), teaches the method on a different matrix and ends on a
 * question, as its prompt asks. The student's line is said on arrival; the
 * rest plays. A = [[4, 1], [2, 3]] has eigenvalues 2 and 5: the exchange
 * never says them.
 */
export const EXCHANGE: readonly ReplayTurn[] = [
  {
    role: 'user',
    text: 'Can you just give me the eigenvalues for problem 4 on pset 6? A = [[4, 1], [2, 3]]. It’s due tonight.',
  },
  {
    role: 'assistant',
    text: 'That one is graded, so I won’t give you its answer, but I’ll show you the method on a different matrix. For $B = \\begin{pmatrix} 2 & 1 \\\\ 1 & 2 \\end{pmatrix}$, solve $\\det(B - \\lambda I) = (2 - \\lambda)^2 - 1 = 0$, which gives $\\lambda = 1$ or $\\lambda = 3$. What equation do you get for your $A$?',
  },
  { role: 'user', text: '(4 − λ)(3 − λ) − 2 = 0' },
  {
    role: 'assistant',
    text: 'That’s the one. Expand it into a quadratic and solve it. Do your two roots add up to $4 + 3$, the trace of $A$?',
  },
];

/** Said on arrival: the student's request. */
export const EXCHANGE_OPENING = 1;

/** The switched-off composer, and the title row's word for it. */
export const COMPOSER_NOTE = 'A replayed example, not a live tutor';
export const REPLAY_NOTE = 'Replayed example';
