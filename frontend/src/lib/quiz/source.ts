/**
 * Where a quiz was entered from, and how to get back.
 *
 * Every link into `/quiz` is built by `buildQuizHref`, which encodes the
 * target and the origin in the URL; the quiz screen reads them back
 * (`lib/quizV2/entry.ts::readEntry`). The quiz embedded in the Tutor takes the
 * same origin as an `EntryRequest` in memory, and `exits.ts` turns it into a
 * destination.
 *
 * The `return` param is a same-origin PATH and nothing else. Anything carrying a
 * scheme or a host is dropped rather than sanitised — an attacker-supplied
 * `?return=` is otherwise an open redirect off a link a student would trust.
 */

import { START_PARAM } from "@/lib/toolHrefs";
import type { QuizSource } from "./types";

/** What an embedded quiz (the Tutor's in-chat quiz, its Practice pane) is
 *  asked to run, and where it came from. */
export interface EntryRequest {
  /** A concept node id. */
  concept?: string;
  /** An abstract course id — "practice on this course". */
  course?: string;
  /** The only scope value: a run over several concepts, one after another. */
  scope?: "due";
  /** The concept ids of a `scope: "due"` run (the Practice pane's plan). */
  queue?: string[];
  /** An attempt id to resume. */
  attempt?: string;
  source: QuizSource;
}

/**
 * A same-origin path we are willing to `router.push`.
 *
 * Must start with a single `/`. `//evil.com` is protocol-relative and leaves the
 * origin; `/\evil.com` is the same trick with a backslash, which some parsers
 * normalise; anything with a scheme is obviously external. Control characters
 * are rejected because they can hide the rest of the string from a naive check.
 */
export function isSafeReturnPath(value: string | null | undefined): value is string {
  if (!value) return false;
  if (!value.startsWith("/")) return false;
  if (value.startsWith("//") || value.startsWith("/\\")) return false;
  if (/[\u0000-\u001f\u007f]/.test(value)) return false;
  return true;
}

/**
 * The href every inbound caller links to. `concept` (a node id) wins over
 * `course`; with neither, the link opens the quiz's own first screen.
 *
 * `start` skips Setup: the student already chose, on the page the link is on.
 * `reviews` opens Quick Reviews (what is due, for the course when one is
 * named) instead of the picker.
 */
export function buildQuizHref(
  target: { concept?: string; course?: string },
  source: QuizSource,
  opts: { start?: boolean; reviews?: boolean } = {},
): string {
  const params = new URLSearchParams();
  if (target.concept) params.set("concept", target.concept);
  else if (target.course) params.set("course", target.course);

  params.set("from", source.kind);
  if (isSafeReturnPath(source.returnTo)) params.set("return", source.returnTo);
  if (source.noteId) params.set("note", source.noteId);
  if (opts.start) params.set(START_PARAM, "1");
  if (opts.reviews) params.set("reviews", "1");

  return `/quiz?${params.toString()}`;
}
