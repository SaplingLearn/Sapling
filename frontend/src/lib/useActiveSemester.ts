"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { SemestersResponse } from "@/lib/api";
import { loadSemesters, peekSemesters, resolveTerms, termHasEnded } from "@/lib/semesters";

export const ACTIVE_SEMESTER_STORAGE_KEY = "sapling_active_semester";
/** Beside the label: the id of the term new enrollments went to when the
 *  student made the choice (the current term; the upcoming one once that has
 *  ended). It is how a term picked while it was running is told apart from a
 *  past term picked on purpose. Missing = a choice stored before this key
 *  existed. */
export const ACTIVE_SEMESTER_EPOCH_STORAGE_KEY = "sapling_active_semester_epoch";
/** Epoch of a choice made before the term list had loaded; the next
 *  successful load replaces it with the real id and resets nothing. */
export const ACTIVE_SEMESTER_EPOCH_PENDING = "pending";
const CHANGE_EVENT = "sapling-active-semester-change";

export type TermScoped = { term?: string | null; terms?: string[] | null };

/** Every term label a course/concept belongs to. Prefers the `terms` array (a
 *  course collapsed across enrollments carries all its terms, #449); falls back
 *  to the singular `term` for older payloads. */
function termsOf(c: TermScoped): string[] {
  if (c.terms && c.terms.length) return c.terms;
  return c.term ? [c.term] : [];
}

/** True if the course/concept belongs to `activeSemester`. The empty string
 *  ("All semesters") always matches. Uses term MEMBERSHIP, so a course enrolled
 *  in both Fall 2025 and Spring 2026 shows on either tab (not just its
 *  most-recent representative term). */
export function courseInTerm(c: TermScoped, activeSemester: string): boolean {
  if (!activeSemester) return true;
  return termsOf(c).includes(activeSemester);
}

/** Distinct term labels in first-seen order, dropping blanks. Flattens the
 *  per-course `terms` array so every enrolled term surfaces as a tab. */
export function distinctTerms(courses: TermScoped[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const c of courses) {
    for (const t of termsOf(c)) {
      if (t && !seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    }
  }
  return out;
}

/** The stored active semester ("" = All semesters), read now. */
export function readActiveSemester(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(ACTIVE_SEMESTER_STORAGE_KEY) ?? "";
  } catch {
    return ""; // storage refused: "All semesters"
  }
}

function epochOf(data: SemestersResponse | null): string | null {
  if (!data) return null;
  const terms = resolveTerms(data);
  return terms.enroll?.id ?? null;
}

/**
 * What to do with a stored selection now that the term list is known.
 *
 *  - "reset": the term has ended and the choice was made in an earlier term
 *    (or carries no epoch: a legacy plain value) — it is a leftover from the
 *    term that was running then, not a decision to browse the past.
 *  - "stamp": the choice was made before the term list loaded; record the
 *    epoch now and keep it.
 *  - "keep": everything else — no label, a term still running or unknown to
 *    the list, or a past term picked in this epoch (a student may browse
 *    Fall 2026 on purpose).
 */
export function judgeStoredSemester(
  label: string,
  epoch: string | null,
  data: SemestersResponse | null,
  today?: Date | string,
): "keep" | "reset" | "stamp" {
  if (!label) return "keep";
  const terms = resolveTerms(data, today);
  const currentEpoch = terms.enroll?.id ?? null;
  if (!currentEpoch) return "keep";
  if (epoch === ACTIVE_SEMESTER_EPOCH_PENDING) return "stamp";
  if (epoch === currentEpoch) return "keep";
  const term = terms.semesters.find((s) => s.label === label);
  if (!term || !termHasEnded(term, terms.today)) return "keep";
  return "reset";
}

/**
 * Check the stored selection against the shared term list (one request per
 * page load, lib/semesters.ts::loadSemesters) and drop a leftover from an
 * ended term back to "All semesters". Never throws, never blocks a render:
 * a failed or missing term list leaves the selection as it is.
 */
export async function revalidateActiveSemester(): Promise<void> {
  if (typeof window === "undefined") return;
  try {
    if (!readActiveSemester()) return;
    const data = await loadSemesters();
    // Read again: the student may have picked something while it loaded.
    const label = readActiveSemester();
    const epoch = window.localStorage.getItem(ACTIVE_SEMESTER_EPOCH_STORAGE_KEY);
    const verdict = judgeStoredSemester(label, epoch, data);
    if (verdict === "stamp") {
      const id = epochOf(data);
      if (id) window.localStorage.setItem(ACTIVE_SEMESTER_EPOCH_STORAGE_KEY, id);
    } else if (verdict === "reset") {
      window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, "");
      window.localStorage.removeItem(ACTIVE_SEMESTER_EPOCH_STORAGE_KEY);
      // Same-tab consumers; other tabs hear the storage event.
      window.dispatchEvent(new Event(CHANGE_EVENT));
    }
  } catch {
    // No term list (offline, an older backend, storage refused): keep it.
  }
}

function subscribeSemester(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === ACTIVE_SEMESTER_STORAGE_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

const noSubscription = () => () => {};

/** [activeSemester, setActiveSemester, hydrated] — persisted to localStorage, cross-tab + same-tab
 *  reactive. `hydrated` is false only while the server-rendered HTML is being
 *  hydrated: there the value is "" (the server cannot see localStorage), and
 *  the stored one follows at once. A screen mounted later (a client-side
 *  navigation) reads the stored value on its FIRST render, so its cached
 *  reads (lib/readCache.ts) are keyed right from the start.
 *
 *  Semantics: the EMPTY string is the default and means "All semesters" —
 *  every surface fetches/filters unscoped. Scoping is strictly opt-in: it
 *  applies only once the user picks a term in the Courses & Semesters hub
 *  (which stores the term label here); the hub's "All semesters" tab clears it
 *  back to "". Nothing auto-resolves a default term — an auto-picked term
 *  silently hides cross-term data (vetoed by the e2e lane, see #360).
 *
 *  The one automatic change is back to "": a term stored while it was the
 *  running term is cleared once that term has ended (judgeStoredSemester). */
export function useActiveSemester(): [string, (v: string) => void, boolean] {
  const sem = useSyncExternalStore(subscribeSemester, readActiveSemester, () => "");
  const hydrated = useSyncExternalStore(noSubscription, () => true, () => false);

  useEffect(() => {
    // After rollover a term stored while it was running would keep every
    // surface filtered to it; a reset arrives through CHANGE_EVENT.
    void revalidateActiveSemester();
  }, []);

  // Stable identity so consumers can safely list it in effect/callback deps.
  const update = useCallback((v: string) => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(ACTIVE_SEMESTER_STORAGE_KEY, v);
    if (v) {
      // Stamp the choice with the term it was made in, so a past term picked
      // on purpose survives revalidateActiveSemester.
      const epoch = epochOf(peekSemesters());
      window.localStorage.setItem(
        ACTIVE_SEMESTER_EPOCH_STORAGE_KEY,
        epoch ?? ACTIVE_SEMESTER_EPOCH_PENDING,
      );
      if (!epoch) void revalidateActiveSemester();
    } else {
      window.localStorage.removeItem(ACTIVE_SEMESTER_EPOCH_STORAGE_KEY);
    }
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return [sem, update, hydrated];
}
