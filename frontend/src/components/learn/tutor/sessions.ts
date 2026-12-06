import type { CSSProperties } from "react";
import type { EnrolledCourse, LoopOpenSession, Session } from "@/lib/api";
import { paletteFor } from "@/lib/data";

/** What a session is (docs/design/tutor-plans-hierarchy.md "Session kinds"):
 *  one of a plan's sessions, a free chat, or an older plan-less loop session. */
export type SessionKind = "plan" | "chat" | "session";

const KINDS: readonly string[] = ["plan", "chat", "session"];

/** The kind fields a session list row, `/status` or the resume entry carries
 *  (the backend derives them; older payloads have neither). */
export type KindFields = { kind?: string | null; plan_id?: string | null };

/** A listed session's kind: its own, else `plan` when it names a plan; null
 *  when the row says nothing (the caller decides, as before kinds). */
export function kindOf(row: KindFields | null | undefined): SessionKind | null {
  if (!row) return null;
  if (row.kind && KINDS.includes(row.kind)) return row.kind as SessionKind;
  return row.plan_id ? "plan" : null;
}

/** One session as the Tutor lists it (sidebar recents, a course, all sessions). */
export type TutorSessionRow = {
  id: string;
  topic: string;
  courseId: string | null;
  startedAt: string;
  /** Still open: it resumes. Otherwise it was wrapped up and opens read-only. */
  open: boolean;
  /** The list's code-built second line ("Reached Proficient"; `Session.summary_line`). */
  summaryLine?: string | null;
  /** What it is; absent while no list has said. */
  kind?: SessionKind | null;
};

export type WhenGroup = "Today" | "Yesterday" | "Previous 7 days" | "Older";
export const WHEN_GROUPS: WhenGroup[] = ["Today", "Yesterday", "Previous 7 days", "Older"];

const DAY_MS = 86_400_000;

function startOfDay(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

export function whenGroup(iso: string, now: Date = new Date()): WhenGroup {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "Older";
  const days = Math.floor((startOfDay(now) - startOfDay(new Date(t))) / DAY_MS);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return "Previous 7 days";
  return "Older";
}

/** "today", "yesterday", "Mon", or "Nov 3" — the short date a row shows. */
export function shortWhen(iso: string, now: Date = new Date()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const g = whenGroup(iso, now);
  if (g === "Today") return "today";
  if (g === "Yesterday") return "yesterday";
  const d = new Date(t);
  if (g === "Previous 7 days") return d.toLocaleDateString(undefined, { weekday: "short" });
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/**
 * Every session the Tutor lists: the loop's open sessions of the course on
 * screen (authoritative, and they include one just started) merged over the
 * student's recent sessions in every course. Newest first, review rows never
 * appear (the backend leaves them out). The open list is the course's newest
 * open sessions, capped (#866 K29): unless it is `complete`, a session older
 * than its oldest may be open and unlisted, so the recents decide that one.
 */
export function mergeSessions(
  recent: Session[] | null,
  open: LoopOpenSession[] | null,
  courseId: string | null,
  complete = true,
): TutorSessionRow[] {
  const rows = new Map<string, TutorSessionRow>();
  for (const s of recent ?? []) {
    rows.set(s.id, {
      id: s.id,
      topic: s.topic,
      courseId: s.course_id,
      startedAt: s.started_at,
      open: !!s.loop_open,
      summaryLine: s.summary_line ?? null,
      kind: kindOf(s as KindFields),
    });
  }
  // The course on screen: its open list decides which of its rows are open —
  // every one when the list is complete, else those it would have listed.
  if (open && courseId) {
    const openIds = new Set(open.map((s) => s.session_id));
    const oldest = complete ? -Infinity : Math.min(...open.map((s) => Date.parse(s.started_at)).filter(Number.isFinite));
    for (const row of rows.values()) {
      if (row.courseId === courseId && row.open && !openIds.has(row.id) && Date.parse(row.startedAt) > oldest) row.open = false;
    }
    for (const s of open) {
      const prev = rows.get(s.session_id);
      rows.set(s.session_id, {
        id: s.session_id,
        topic: s.topic || prev?.topic || "",
        courseId,
        startedAt: s.started_at || prev?.startedAt || "",
        open: true,
        summaryLine: prev?.summaryLine ?? null,
        kind: kindOf(s as KindFields) ?? prev?.kind ?? null,
      });
    }
  }
  return [...rows.values()].sort((a, b) => Date.parse(b.startedAt || "0") - Date.parse(a.startedAt || "0"));
}

/** The course colour: its own, else the one the dashboard, calendar and graph
 *  give it (`paletteFor` its id), never a pick by its place in a list. */
export function courseColor(course: EnrolledCourse | undefined): string {
  return course?.color || paletteFor(course?.course_id);
}

/** A course dot's colour (`.cdot` paints `--dot`): runtime data, so it rides a custom property. */
export function dotColor(color: string): CSSProperties {
  return { "--dot": color } as CSSProperties;
}

/** A session's name. One with no topic, or titled after its course (which
 *  the breadcrumb and the course dot already show), is named by its kind. */
export function sessionTitle(row: Pick<TutorSessionRow, "topic" | "kind">, course?: EnrolledCourse): string {
  const topic = row.topic?.trim() ?? "";
  const fallback = row.kind === "chat" ? "Chat" : "Session";
  if (!topic) return fallback;
  const sameAsCourse = !!course && [course.course_name, course.nickname, course.course_code]
    .some((n) => !!n && n.trim().toLowerCase() === topic.toLowerCase());
  return sameAsCourse ? fallback : topic;
}

/** The session a start wraps up first (A60, #866 Z64): only ever a plan-less
 *  loop session (`session` kind), never a plan session or a chat
 *  (docs/design/tutor-plans-hierarchy.md). The one on screen while it is open;
 *  with none on screen (a read-only transcript), the course's newest listed
 *  open one of that kind. A listed row that names no kind is read as before
 *  kinds (a loop session), unless it names a plan. */
export function sessionToLeave(
  onScreen: { id: string; open: boolean; kind: SessionKind } | null,
  open: (LoopOpenSession & KindFields)[] | null,
): string | null {
  if (onScreen) return onScreen.open && onScreen.kind === "session" ? onScreen.id : null;
  return open?.find((s) => (kindOf(s) ?? "session") === "session")?.session_id ?? null;
}

/** The session a start of `startKind` wraps up first: a chat wraps nothing up;
 *  another start, with `closeCurrent`, what `sessionToLeave` names. */
export function leavingFor(
  closeCurrent: boolean,
  startKind: SessionKind,
  onScreen: { id: string | null; open: boolean; kind: SessionKind },
  open: (LoopOpenSession & KindFields)[] | null,
): string | null {
  if (!closeCurrent || startKind === "chat") return null;
  return sessionToLeave(onScreen.id ? { id: onScreen.id, open: onScreen.open, kind: onScreen.kind } : null, open);
}

/** The Tutor sidebar's chats: every session no plan runs, named, newest first as listed. */
export function sidebarChats(rows: readonly TutorSessionRow[], courses: readonly EnrolledCourse[] | null) {
  return rows.filter((r) => r.kind !== "plan").map((r) => ({
    ...r, title: sessionTitle(r, courses?.find((c) => c.course_id === r.courseId)), when: r.startedAt,
  }));
}
