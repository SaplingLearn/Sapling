import { getSemesters } from "@/lib/api";
import type { EnrolledCourse, Semester, SemestersResponse } from "@/lib/api";
import { IS_TEST_MODE, now } from "@/lib/testMode";

// Mirrors the `sort_key` formula in migration 0019: year * 10 + term ordinal.
const TERM_ORDINALS: Record<string, number> = {
  spring: 1,
  summer: 2,
  fall: 3,
  winter: 4,
};

/**
 * Derive a `sort_key`-equivalent rank from a term label ("Fall 2025" -> 20253).
 *
 * Only used when `/api/semesters` gave us nothing to key on; when a real
 * semester row exists its `sort_key` always wins. Returns null when the label
 * carries no year, since there is then no defensible ordering for it.
 */
export function termRankFromLabel(label: string): number | null {
  const year = label.match(/\b(\d{4})\b/);
  if (!year) return null;
  const term = label.toLowerCase().match(/\b(spring|summer|fall|winter)\b/);
  return Number(year[1]) * 10 + (term ? TERM_ORDINALS[term[1]] : 0);
}

// Local calendar date as YYYY-MM-DD. Not toISOString(), which converts to UTC
// and lands on the wrong day either side of midnight.
function toISODate(today: Date | string): string {
  if (typeof today === "string") return today.slice(0, 10);
  const month = String(today.getMonth() + 1).padStart(2, "0");
  const day = String(today.getDate()).padStart(2, "0");
  return `${today.getFullYear()}-${month}-${day}`;
}

/**
 * The current term. The SERVER decides it (#766): pass `serverCurrentId` —
 * `GET /api/semesters`' `current_term_id` — and that row wins, because the
 * browser's clock and timezone can disagree with the backend's on a boundary
 * day, and the backend is what enrolls and resolves offerings.
 *
 * Without it (the fetch failed, an older backend, or a frozen test-mode clock
 * that must stay authoritative for determinism) this falls back to mirroring
 * `services/academics.py::current_term` against `today`: the
 * highest-`sort_key` term whose [start_date, end_date] contains today; in a
 * gap, the most recently STARTED term (never a future one seeded ahead of
 * time); before every term, the soonest. Date bounds are compared as
 * YYYY-MM-DD strings, where lexicographic order is chronological order.
 */
export function currentTerm(
  semesters: Semester[] | null | undefined,
  today: Date | string = new Date(),
  serverCurrentId?: string | null,
): Semester | null {
  if (!semesters || semesters.length === 0) return null;
  if (serverCurrentId) {
    const fromServer = semesters.find((s) => s.id === serverCurrentId);
    if (fromServer) return fromServer;
  }
  const d = toISODate(today);
  const start = (s: Semester) => (s.start_date || "").slice(0, 10);
  const byRank = [...semesters].sort((a, b) => (b.sort_key ?? 0) - (a.sort_key ?? 0));
  const containing = byRank.find(
    (s) =>
      s.start_date &&
      s.end_date &&
      start(s) <= d &&
      s.end_date.slice(0, 10) >= d,
  );
  if (containing) return containing;
  const dated = byRank.filter((s) => start(s));
  const started = dated
    .filter((s) => start(s) <= d)
    .sort((a, b) => start(b).localeCompare(start(a)));
  if (started.length) return started[0];
  const upcoming = [...dated].sort(
    (a, b) => start(a).localeCompare(start(b)) || (a.sort_key ?? 0) - (b.sort_key ?? 0),
  );
  return upcoming[0] ?? byRank[0];
}

function rankIndex(semesters: Semester[] | null | undefined): Map<string, number> {
  const index = new Map<string, number>();
  for (const s of semesters ?? []) {
    if (s.label) index.set(s.label, s.sort_key ?? 0);
  }
  return index;
}

function labelRank(label: string, index: Map<string, number>): number | null {
  const known = index.get(label);
  return known !== undefined ? known : termRankFromLabel(label);
}

// Most recent first; labels we can't rank at all sort to the end.
function compareLabels(a: string, b: string, index: Map<string, number>): number {
  const ra = labelRank(a, index);
  const rb = labelRank(b, index);
  if (ra !== null && rb !== null) return rb - ra || a.localeCompare(b);
  if (ra !== null) return -1;
  if (rb !== null) return 1;
  return a.localeCompare(b);
}

const NO_SEMESTER_INDEX: Map<string, number> = new Map();

/**
 * Most-recent-first comparator for bare term labels, for callers that have no
 * `/api/semesters` rows to key on (e.g. the transcript's per-semester groups).
 * Label-derived ranks only; unrankable labels sort to the end.
 */
export function compareTermLabels(a: string, b: string): number {
  return compareLabels(a, b, NO_SEMESTER_INDEX);
}

/**
 * Distinct term labels off a course list, most recent first — the semester
 * chips on the gradebook landing. Courses with no term contribute nothing;
 * a chip for them would filter to an empty gradebook.
 */
export function courseTermLabels(
  courses: EnrolledCourse[] | null | undefined,
  semesters?: Semester[] | null,
): string[] {
  const index = rankIndex(semesters);
  const labels = new Set<string>();
  for (const course of courses ?? []) {
    const label = (course.term || "").trim();
    if (label) labels.add(label);
  }
  return Array.from(labels).sort((a, b) => compareLabels(a, b, index));
}

/** True once `today` is past the term's last day. A term with no end date is
 *  never called ended: there is nothing to judge it by. */
export function termHasEnded(term: Semester, today: Date | string = new Date()): boolean {
  const end = (term.end_date || "").slice(0, 10);
  return end !== "" && end < toISODate(today);
}

/** `/api/semesters` read for the two questions the client asks of it. */
export interface ResolvedTerms {
  semesters: Semester[];
  /** The current term (`currentTerm`'s rule). */
  current: Semester | null;
  /** The term a new enrollment goes to: the server's `enroll_term_id` (the
   *  current term, or the upcoming one once the current term has ended); on
   *  an older backend that does not send it, the current term. */
  enroll: Semester | null;
  /** YYYY-MM-DD the terms were judged against. */
  today: string;
}

/**
 * Resolve the current and enroll terms off a `/api/semesters` response.
 *
 * The server's ids win, except under the frozen test-mode clock (#426), which
 * must stay authoritative so every page agrees on "now" (the same rule as the
 * gradebook landing); there the current term comes from the frozen date and
 * the enroll term is that same term.
 */
export function resolveTerms(
  data: SemestersResponse | null | undefined,
  today: Date | string = new Date(now()),
  trustServer: boolean = !IS_TEST_MODE,
): ResolvedTerms {
  const semesters = data?.semesters ?? [];
  const current = currentTerm(semesters, today, trustServer ? data?.current_term_id : null);
  const fromServer = trustServer && data?.enroll_term_id
    ? semesters.find((s) => s.id === data.enroll_term_id) ?? null
    : null;
  return { semesters, current, enroll: fromServer ?? current, today: toISODate(today) };
}

/**
 * True when a new enrollment can no longer go into `term`.
 *
 * The server's enroll term settles it: a term ranked below it is over by the
 * server's clock, which is the clock that files the enrollment. The browser's
 * date would disagree for a few hours at every rollover (the evening of the
 * last day in a timezone behind the server's) and add a course into the term
 * that just ended. The date is the fallback when either rank is unknown.
 */
export function termClosedToEnrollment(term: Semester, terms: ResolvedTerms): boolean {
  const enrollRank = terms.enroll?.sort_key;
  if (typeof enrollRank === "number" && typeof term.sort_key === "number") {
    return term.sort_key < enrollRank;
  }
  return termHasEnded(term, terms.today);
}

/**
 * The semester tabs of the Courses & Semesters hub, most recent first: every
 * term the student holds a course in, plus every term they can still enroll
 * in — the enroll term and any term that has not ended, so an upcoming term
 * has a tab before the student holds anything in it.
 */
export function semesterTabLabels(heldLabels: string[], terms: ResolvedTerms): string[] {
  const index = rankIndex(terms.semesters);
  const labels = new Set<string>();
  for (const held of heldLabels) {
    const label = (held || "").trim();
    if (label) labels.add(label);
  }
  if (terms.enroll?.label) labels.add(terms.enroll.label);
  for (const s of terms.semesters) {
    if (s.label && !termClosedToEnrollment(s, terms)) labels.add(s.label);
  }
  return Array.from(labels).sort((a, b) => compareLabels(a, b, index));
}

/**
 * The term label an "Add course" sends for the tab being viewed.
 *
 * The viewed term, unless it has ended: a course added from "All semesters"
 * or from a past term's tab goes to the enroll term, never into a term that
 * is over. A tab the term list does not know is judged by its label's rank
 * against the enroll term's. With no term list at all (the fetch failed) the
 * viewed tab is sent as it always was, and `undefined` leaves the choice to
 * the backend.
 */
export function addTermLabel(activeLabel: string, terms: ResolvedTerms): string | undefined {
  const fallback = terms.enroll?.label || undefined;
  if (!activeLabel) return fallback;
  if (!fallback) return activeLabel;
  const known = terms.semesters.find((s) => s.label === activeLabel);
  if (known) return termClosedToEnrollment(known, terms) ? fallback : activeLabel;
  const rank = termRankFromLabel(activeLabel);
  const enrollRank = terms.enroll?.sort_key ?? null;
  return rank !== null && enrollRank !== null && rank < enrollRank ? fallback : activeLabel;
}

// `GET /api/semesters`, shared: one request serves every consumer that asks
// within SEMESTERS_MAX_AGE_MS (the list changes a few times a year, but a tab
// left open across a term boundary must not keep the old current term).
const SEMESTERS_MAX_AGE_MS = 5 * 60 * 1000;
let semestersCache: { promise: Promise<SemestersResponse>; at: number } | null = null;
let semestersLatest: SemestersResponse | null = null;

/** The shared term list. Rejects when the request fails; a failure is not
 *  cached, so the next caller tries again. */
export function loadSemesters(): Promise<SemestersResponse> {
  const cached = semestersCache;
  if (cached && Date.now() - cached.at < SEMESTERS_MAX_AGE_MS) return cached.promise;
  let promise: Promise<SemestersResponse>;
  try {
    promise = Promise.resolve(getSemesters()).then((data) => {
      if (!data || !Array.isArray(data.semesters)) throw new Error("no semesters in response");
      semestersLatest = data;
      return data;
    });
  } catch (err) {
    promise = Promise.reject(err);
  }
  const entry = { promise, at: Date.now() };
  semestersCache = entry;
  promise.catch(() => {
    if (semestersCache === entry) semestersCache = null;
  });
  return promise;
}

/** The term list if a fresh one has loaded, without a request — else null. */
export function peekSemesters(): SemestersResponse | null {
  const cached = semestersCache;
  if (!cached || Date.now() - cached.at >= SEMESTERS_MAX_AGE_MS) return null;
  return semestersLatest;
}

/** For tests. */
export function resetSemestersCache(): void {
  semestersCache = null;
  semestersLatest = null;
}
