"use client";
/**
 * The student's own school answer, read off their own GET /api/profile/{id}:
 *
 *  - `typed`: the school they typed themselves (`school_name`), `null` for none;
 *  - `listed`: whether one of their courses is from a school Sapling lists
 *    (the backend's `school_listed`; an older backend without it is read from
 *    `school` differing from the typed name). It is what "Only people at your
 *    school" and the school directory need, and it changes with enrollments.
 *
 * Callers: whether a course surface offers Boston University's catalog (the
 * Courses & Semesters modal and the upload modal's inline add, showCatalog),
 * Social's notes for an unlisted school, and Settings' visibility choices.
 *
 * Each half is `undefined` while unknown (not asked yet, in flight, or the
 * read failed): callers then behave as before (the catalog, every choice).
 * One read per student, shared by every caller. A saved school name
 * (`rememberOwnSchoolName`) and an enrollment change (`refreshOwnSchool`) each
 * outrank any read started before them, for their own half only.
 */
import React from "react";
import { fetchPublicProfile } from "@/lib/api";

interface OwnSchool {
  typed: string | null | undefined;
  listed: boolean | undefined;
}
const known = new Map<string, OwnSchool>();
const inFlight = new Map<string, Promise<void>>();
/** Bumped by a confirmed name save / an enrollment change: older reads lose that half. */
const typedGen = new Map<string, number>();
const listedGen = new Map<string, number>();
const listeners = new Set<() => void>();

const clean = (v: string | null | undefined) => v?.trim() || null;
const gen = (m: Map<string, number>, id: string) => m.get(id) ?? 0;
const bumpGen = (m: Map<string, number>, id: string) => m.set(id, gen(m, id) + 1);
const notify = () => listeners.forEach(l => l());

type ProfileSchool = { school?: string | null; school_name?: string | null; school_listed?: boolean };

/** Whether the profile names a listed school: the backend's flag, else `school` not being the typed name. */
function listedOf(prof: ProfileSchool): boolean {
  if (typeof prof.school_listed === "boolean") return prof.school_listed;
  const shown = clean(prof.school);
  return shown !== null && shown !== clean(prof.school_name);
}

function load(userId: string): Promise<void> {
  let p = inFlight.get(userId);
  if (!p) {
    const tg = gen(typedGen, userId);
    const lg = gen(listedGen, userId);
    // Started in a .then, so a throw of any kind lands as a rejection.
    const run: Promise<void> = Promise.resolve().then(() => fetchPublicProfile(userId)).then(prof => {
      const cur = known.get(userId) ?? { typed: undefined, listed: undefined };
      known.set(userId, {
        typed: gen(typedGen, userId) === tg ? clean(prof.school_name) : cur.typed,
        listed: gen(listedGen, userId) === lg ? listedOf(prof as ProfileSchool) : cur.listed,
      });
    }).finally(() => {
      if (inFlight.get(userId) === run) inFlight.delete(userId);
    });
    p = run;
    inFlight.set(userId, p);
  }
  return p;
}

/** Records a school name the student just saved. Whether their school is
 *  listed comes from their courses, not the name: it is kept, or read. */
export function rememberOwnSchoolName(userId: string, value: string | null): void {
  bumpGen(typedGen, userId);
  const prev = known.get(userId);
  known.set(userId, { typed: clean(value), listed: prev?.listed });
  notify();
}

/** The student's courses changed: whether their school is listed is read again. */
export function refreshOwnSchool(userId: string): void {
  bumpGen(listedGen, userId);
  const prev = known.get(userId);
  if (prev) known.set(userId, { ...prev, listed: undefined });
  inFlight.delete(userId);
  notify();
}

/** Test hook: forget every student's answer. */
export function resetOwnSchoolNameCache(): void {
  known.clear();
  inFlight.clear();
  typedGen.clear();
  listedGen.clear();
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

/** The student's own school answer, read when either half is unknown. */
function useOwnSchool(userId: string | null | undefined, enabled: boolean): OwnSchool | undefined {
  const [tick, bump] = React.useReducer((n: number) => n + 1, 0);
  React.useEffect(() => {
    listeners.add(bump);
    return () => { listeners.delete(bump); };
  }, []);
  React.useEffect(() => {
    if (!userId || !enabled) return;
    const own = known.get(userId);
    if (own && own.typed !== undefined && own.listed !== undefined) return;
    let live = true;
    load(userId).then(() => { if (live) bump(); }, () => {});
    return () => { live = false; };
  }, [userId, enabled, tick]);
  return userId ? known.get(userId) : undefined;
}

/** The typed school, `null` for none, `undefined` while unknown. Asks only while `enabled`. */
export function useOwnSchoolName(userId: string | null | undefined, enabled = true): string | null | undefined {
  return useOwnSchool(userId, enabled)?.typed;
}

/** Whether one of the student's courses is from a school Sapling lists; `undefined` while unknown. */
export function useListedSchool(userId: string | null | undefined, enabled = true): boolean | undefined {
  return useOwnSchool(userId, enabled)?.listed;
}

/**
 * A school Sapling doesn't list: the student typed one, and none of their
 * courses is from a listed school. Such a student has no classmates on
 * Sapling yet (directory, school-scoped lists).
 */
export function isUnlistedSchool(own: { typed: string | null; listed: boolean }): boolean {
  return own.typed !== null && !own.listed;
}

/** isUnlistedSchool for the student; `undefined` while either half is unknown. */
export function useUnlistedSchool(userId: string | null | undefined, enabled = true): boolean | undefined {
  const own = useOwnSchool(userId, enabled);
  if (own?.typed === undefined || own.listed === undefined) return undefined;
  return isUnlistedSchool({ typed: own.typed, listed: own.listed });
}
