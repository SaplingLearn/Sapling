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
import type { QuizSession, QuizSource, SourceKind } from "./types";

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

/** Where Cancel on quiz home goes: the origin if there was one, else the
 *  dashboard (§5 B1.8) — cancelling out of a quiz you never started should not
 *  drop you on a concept you didn't come from. */
export function cancelTarget(session: QuizSession): string {
  return safeReturn(session.source.returnTo) ?? "/dashboard";
}

/** What the page a back link returns to is called, by its path. */
const BACK_LABELS: Record<string, string> = {
  "/study": "Study",
  "/dashboard": "Dashboard",
  "/dashboard/graph": "Graph Mode",
  "/notetaker": "Notes",
  // a quiz opened from the Tutor (its practice set, or its course page) goes back there
  "/learn": "Tutor",
};

/** Where a back link lands when the page it would return to is hidden from
 *  this student: where NavFeatureGate sends a hidden feature's routes. */
const VISIBLE_FALLBACK = "/dashboard";

/**
 * The back button in the quiz page's header: where it goes and what it says.
 *
 * It returns to wherever the quiz was opened from. With no origin (the URL
 * typed in, a bare `/quiz`) it goes to the Study hub, which is where the quiz
 * lives in the nav and the one page every quiz can be started from.
 *
 * `isHidden` says whether a path's feature is switched off for this student
 * (a `hide_*` flag, lib/useNavHidden.ts). Quiz has a flag of its own, so it
 * can be open while Study (or the page it was opened from) is hidden: the
 * link then goes to the Dashboard instead of a page that would only bounce
 * there.
 */
export function backLink(
  source: QuizSource,
  isHidden: (path: string) => boolean = () => false,
): { href: string; label: string } {
  const wanted = safeReturn(source.returnTo) ?? "/study";
  const href = isHidden(wanted) ? VISIBLE_FALLBACK : wanted;
  return { href, label: BACK_LABELS[href.split(/[?#]/)[0]] ?? "Back" };
}
