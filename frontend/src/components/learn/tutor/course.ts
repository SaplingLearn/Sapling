"use client";
// A course's reads for the Tutor's course page (ChatCourse): where the student
// is on the course's concepts, and the course's upcoming work.
import { useCallback, useEffect, useState } from "react";
import { useUser } from "@/context/UserContext";
import { getUpcomingAssignments, type Assignment } from "@/lib/api";
import type { GraphNode } from "@/lib/data";

/** How many concepts "Where you are" lists. */
const WHERE_MAX = 5;

const score = (n: GraphNode): number | null => (n.mastery_tier === "unexplored" ? null : n.mastery_score);

type CourseConcept = { id: string; name: string; score: number | null };

/** "Where you are": the course's concepts, strongest first, the ones not
 *  started yet last. */
export function whereYouAre(nodes: readonly GraphNode[], max = WHERE_MAX): CourseConcept[] {
  return nodes
    .filter((n) => !n.is_subject_root)
    .map((n) => ({ id: n.id, name: n.name, score: score(n) }))
    .sort((a, b) => (b.score ?? -1) - (a.score ?? -1))
    .slice(0, max);
}

/** "Start with my weakest": the started concept with the lowest score; null
 *  when nothing is started yet. */
export function weakestStarted(nodes: readonly GraphNode[]): CourseConcept | null {
  let weak: CourseConcept | null = null;
  for (const n of nodes) {
    const s = n.is_subject_root ? null : score(n);
    if (s != null && (weak === null || s < (weak.score ?? 1))) weak = { id: n.id, name: n.name, score: s };
  }
  return weak;
}

/** A due date's calendar day, local: a bare `YYYY-MM-DD` is that day, not UTC midnight. */
function dueDay(iso: string): Date | null {
  const bare = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  const d = bare ? new Date(Number(bare[1]), Number(bare[2]) - 1, Number(bare[3])) : new Date(iso);
  return Number.isNaN(d.getTime()) ? null : new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

/** "Dec 10": an upcoming due date's day; null when past or unreadable. */
export function dueDate(iso: string | null, now: Date = new Date()): string | null {
  const day = iso ? dueDay(iso) : null;
  if (!day) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (day.getTime() < today.getTime()) return null;
  return day.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** A session's day on the course page: "Today", else "Nov 20". */
export function sessionDay(iso: string, now: Date = new Date()): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (d.toDateString() === now.toDateString()) return "Today";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** The course's upcoming assignments, soonest first (the Dashboard's read). */
export function useCourseUpcoming(courseId: string) {
  const { userId } = useUser();
  const [state, setState] = useState<{ items: Assignment[] | null; failed: boolean }>({ items: null, failed: false });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    getUpcomingAssignments(userId)
      .then((r) => { if (live) setState({ items: r.assignments ?? [], failed: false }); })
      .catch(() => { if (live) setState({ items: null, failed: true }); });
    return () => { live = false; };
  }, [userId, attempt]);
  const retry = useCallback(() => { setState({ items: null, failed: false }); setAttempt((a) => a + 1); }, []);
  const items = (state.items ?? [])
    .filter((a) => a.course_id === courseId && dueDate(a.due_date) !== null)
    .sort((a, b) => (dueDay(a.due_date ?? "")?.getTime() ?? 0) - (dueDay(b.due_date ?? "")?.getTime() ?? 0))
    .slice(0, 4);
  return { items: state.items === null ? null : items, failed: state.failed, retry };
}
