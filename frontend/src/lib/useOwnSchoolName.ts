"use client";
/**
 * The school a student typed themselves (`school_name` on their own
 * GET /api/profile/{id}), and whether a course surface offers Boston
 * University's catalog: the Courses & Semesters modal and the upload modal's
 * inline add (showCatalog).
 *
 * `undefined` while unknown (not asked yet, in flight, or the read failed):
 * callers then behave as for a BU student, as they did before. `null` = no
 * typed school. One read per student per page load, shared by every caller;
 * Settings' School field records a saved school through
 * `rememberOwnSchoolName`, which also outranks any read started before it.
 */
import React from "react";
import { fetchPublicProfile } from "@/lib/api";

const known = new Map<string, string | null>();
const inFlight = new Map<string, Promise<void>>();
/** Bumped by every confirmed save: a read started under an older generation is dropped. */
const generation = new Map<string, number>();
const listeners = new Set<() => void>();

const clean = (v: string | null | undefined) => v?.trim() || null;

function load(userId: string): Promise<void> {
  let p = inFlight.get(userId);
  if (!p) {
    const gen = generation.get(userId) ?? 0;
    // Started in a .then, so a throw of any kind lands as a rejection.
    p = Promise.resolve().then(() => fetchPublicProfile(userId)).then(
      prof => {
        if ((generation.get(userId) ?? 0) === gen) known.set(userId, clean(prof.school_name));
      },
      err => {
        inFlight.delete(userId);
        throw err;
      },
    );
    inFlight.set(userId, p);
  }
  return p;
}

/** Records a school the student just saved, so open surfaces follow it. */
export function rememberOwnSchoolName(userId: string, value: string | null): void {
  generation.set(userId, (generation.get(userId) ?? 0) + 1);
  known.set(userId, clean(value));
  inFlight.delete(userId);
  listeners.forEach(l => l());
}

/** Test hook: forget every student's answer. */
export function resetOwnSchoolNameCache(): void {
  known.clear();
  inFlight.clear();
  generation.clear();
}

/**
 * Whether to offer the catalog: always, unless the student typed a school
 * AND holds no catalog course (a BU student who typed "Boston University"
 * keeps it). Unknown = the catalog.
 */
export function showCatalog(
  schoolName: string | null | undefined,
  courses: ReadonlyArray<{ custom?: boolean }>,
): boolean {
  if (!schoolName) return true;
  return courses.some(c => !c.custom);
}

/** The typed school, `null` for none, `undefined` while unknown. Asks only while `enabled`. */
export function useOwnSchoolName(userId: string | null | undefined, enabled = true): string | null | undefined {
  const [, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    listeners.add(bump);
    return () => { listeners.delete(bump); };
  }, []);
  React.useEffect(() => {
    if (!userId || !enabled || known.has(userId)) return;
    let live = true;
    load(userId).then(() => { if (live) bump(); }, () => {});
    return () => { live = false; };
  }, [userId, enabled]);
  return userId && known.has(userId) ? known.get(userId) : undefined;
}
