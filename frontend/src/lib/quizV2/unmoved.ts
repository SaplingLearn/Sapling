/**
 * Why an answer moved no mastery, in the student's words (spec §8.2).
 *
 * The server names the reason as a code — `not_verified`, `farm_guarded`,
 * `lint_excluded` — because a code is what the telemetry and the exclusion
 * rules key on. The feedback panel printed that code straight onto the
 * screen, so a student who answered correctly read:
 *
 *     Nice work!
 *     not_verified
 *
 * which tells them nothing, looks like a fault in their answer, and reads
 * like a leaked variable name — because it is one.
 *
 * Each line below says the same thing the code says, and every one of them
 * makes the same two promises: it is about the QUESTION or the RECORD, not
 * about the student, and it does not imply the answer was wrong. A student
 * who is told "that didn't count" with no reason concludes the quiz is
 * broken or that they are.
 */

/** §8.2's exclusions, the same list as `services/quiz_v2/evidence.py`. */
export type UnmovedReason =
  | "not_verified"
  | "lint_excluded"
  | "practice_only"
  | "reported"
  | "farm_guarded"
  | "revealed"
  | "self_assessed"
  | "no_concept"
  | "ungraded"
  | "skipped";

const COPY: Record<UnmovedReason, string> = {
  // A145: the question did not pass its own checks, so what it measures is
  // not certain enough to move anything.
  not_verified: "This one didn't pass our checks, so it doesn't count towards your mastery.",
  // A132: the answer was available from a cue in the question.
  lint_excluded: "This question gave too much away, so it doesn't count towards your mastery.",
  // Trov #175: only material the course itself produced writes keys that
  // count. A question written from the student's own notes (or from no
  // course material at all) is practice, and says so without blame.
  practice_only: "This question wasn't written from your course's own material, so it's practice and doesn't count towards your mastery.",
  reported: "You reported this one, so it doesn't count towards your mastery.",
  // A100: the concept already counted inside the window. Said as "already",
  // never as a refusal — the practice was still worth doing.
  farm_guarded: "You've already got credit for this concept recently — the practice still counts.",
  revealed: "You'd already seen the answer to this one, so it doesn't count towards your mastery.",
  // §5.4: an honest "I missed it" must never read as a punishment.
  self_assessed: "Marking your own answer is for your score, not your mastery.",
  no_concept: "This concept isn't in your map any more, so there's nothing to update.",
  // §5.4: ours to fix, and it says so rather than blaming the answer.
  ungraded: "We couldn't grade this one, so it doesn't count towards your mastery.",
  skipped: "Skipped questions don't count towards your mastery.",
};

/**
 * The sentence for a reason code, or null.
 *
 * Null rather than the code for anything unrecognised: a server newer than
 * this build would otherwise put its new code on the screen, and no message
 * at all is better than a leaked identifier.
 */
export function unmovedCopy(reason: string | null | undefined): string | null {
  if (!reason) return null;
  return COPY[reason as UnmovedReason] ?? null;
}
