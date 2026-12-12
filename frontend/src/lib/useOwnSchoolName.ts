"use client";
/**
 * The school a student typed themselves (`school_name` on their own
 * GET /api/profile/{id}), for the surfaces that must not offer Boston
 * University's catalog to a student at another school: the Courses &
 * Semesters modal and the upload modal's inline add.
 *
 * `undefined` while unknown (not asked yet, in flight, or the read failed):
 * callers then behave as for a BU student, as they did before. `null` = no
 * typed school. One read per student per page load, shared by every caller;
 * Settings' School field updates it through `rememberOwnSchoolName`.
 */
import React from "react";
import { fetchPublicProfile } from "@/lib/api";

const known = new Map<string, string | null>();
const inFlight = new Map<string, Promise<string | null>>();
const listeners = new Set<() => void>();

function load(userId: string): Promise<string | null> {
  let p = inFlight.get(userId);
  if (!p) {
    // Started in a .then, so a throw of any kind lands as a rejection.
    p = Promise.resolve().then(() => fetchPublicProfile(userId)).then(
      prof => {
        const v = prof.school_name?.trim() || null;
        known.set(userId, v);
        return v;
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
  known.set(userId, value?.trim() || null);
  inFlight.delete(userId);
  listeners.forEach(l => l());
}

/** Test hook: forget every student's answer. */
export function resetOwnSchoolNameCache(): void {
  known.clear();
  inFlight.clear();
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
