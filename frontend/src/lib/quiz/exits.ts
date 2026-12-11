/**
 * Where the quiz sends you when you leave it (R-10).
 *
 * The old screen pushed `/learn` for Cancel, Exit and Done alike, which dropped
 * a student who arrived from the graph into a tutor session they never asked for.
 * The rule now: go back where you came from, and if that is unknown, go to the
 * dashboard's graph with the concept you were quizzing open. Nothing ever lands
 * on `/learn` without a session.
 */

import { isSafeReturnPath } from "./source";
import type { QuizSession, SourceKind } from "./types";

/** The dashboard honours `?node=<id>` by opening that concept's card (C1). The
 *  Tree page it used to open is gone (#950); old `/tree` links redirect here. */
function graphHref(conceptId: string | undefined): string {
  return conceptId ? `/dashboard?node=${encodeURIComponent(conceptId)}` : "/dashboard";
}

/** A safe return path, or undefined. One saved before the Tree page went
 *  (`/tree?node=…`, in a stored session or an old link) goes straight to the
 *  dashboard with the same query, skipping the redirect hop. */
function safeReturn(returnTo: string | undefined): string | undefined {
  if (!isSafeReturnPath(returnTo)) return undefined;
  return /^\/tree(?=[?#]|$)/.test(returnTo) ? returnTo.replace(/^\/tree/, "/dashboard") : returnTo;
}

/** The destination for "Back", for the mid-quiz leave, and for Cancel. */
export function returnToSource(session: QuizSession): string {
  // Re-checked at use, not only at parse: a session can come back off
  // localStorage, where anything could have been written.
  return safeReturn(session.source.returnTo) ?? graphHref(session.source.conceptId || session.conceptId || undefined);
}

const SOURCE_LABELS: Record<SourceKind, string> = {
  // A quiz opened from the old Tree page (a saved session, an old link).
  tree: "Back to dashboard",
  notes: "Back to your note",
  dashboard: "Back to dashboard",
  nav: "Back to dashboard",
  link: "Back to dashboard",
  quiz: "Back to dashboard",
};

/** The label on the secondary exit. Anything unrecognised reads as the
 *  dashboard, which is where `returnToSource` falls back to as well. */
export function sourceLabel(kind: SourceKind): string {
  return SOURCE_LABELS[kind] ?? SOURCE_LABELS.dashboard;
}
