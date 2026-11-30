"use client";
// What the course already holds, read as the Study hub reads it: the student's
// flashcards (one deck per topic), notes, study guides and quiz attempts; and
// from /api/learn/artifacts the lesson artifacts made for the course and the
// mistake log (§13 A154); and, with `saved_items`, their saved replies.
// Nothing here writes; a failed read leaves its kind out (the pane never
// invents an artifact), and `failed` names which reads failed.
import { useCallback, useEffect, useState } from "react";
import { getFlashcards, listNotes } from "@/lib/api";
import { listAttempts } from "@/lib/quiz/api";
import type { AttemptSummary } from "@/lib/quiz/types";
import { listGuides } from "@/lib/studyGuide/api";
import type { GuideCard } from "@/lib/studyGuide/types";
import type { Note } from "@/lib/types";
import type { Artifact, Card } from "./model";
import { listArtifacts, listMistakes, type MistakeRow, type TutorArtifactRow } from "./api";
import { listSaved, type SavedItem } from "../../tutor/saved";

/** How many recent quiz attempts the practice artifact reads. */
const ATTEMPTS_READ = 50;

type RawCard = { id: string; topic?: string | null; course_id?: string | null; front?: string; back?: string; last_rating?: number | null };

export function decksOf(cards: readonly RawCard[], courseId: string | null): Extract<Artifact, { kind: "flashcards" }>[] {
  const byTopic = new Map<string, Card[]>();
  for (const c of cards) {
    if (courseId && c.course_id && c.course_id !== courseId) continue;
    const topic = (c.topic ?? "").trim() || "Cards";
    const list = byTopic.get(topic) ?? [];
    list.push({ id: c.id, front: c.front ?? "", back: c.back ?? "", topic, lastRating: c.last_rating ?? null });
    byTopic.set(topic, list);
  }
  return [...byTopic.entries()].map(([topic, list]) => ({ kind: "flashcards", id: `cards:${topic}`, title: `${topic} flashcards`, topic, cards: list }));
}

export function notesOf(notes: readonly Note[]): Extract<Artifact, { kind: "notes" }>[] {
  return notes.map((n) => ({ kind: "notes", id: `note:${n.id}`, title: n.title || "Untitled note", noteId: n.id, summary: n.last_summary, body: n.body, updatedAt: n.updated_at }));
}

export function guidesOf(guides: readonly GuideCard[], courseId: string | null): Extract<Artifact, { kind: "guide" }>[] {
  return guides.filter((g) => !courseId || g.course_id === courseId).filter((g) => g.status === "ready")
    .map((g) => ({ kind: "guide", id: `guide:${g.id}`, title: g.title, guide: g }));
}

/** One practice artifact: the course's attempts, newest first, on `concepts` when given. */
export function practiceOf(attempts: readonly AttemptSummary[], courseId: string | null, concepts?: ReadonlySet<string>): Extract<Artifact, { kind: "practice" }>[] {
  const mine = attempts.filter((t) => (!courseId || t.course_id === courseId) && (!concepts || concepts.has(t.concept_node_id)));
  return mine.length ? [{ kind: "practice", id: "practice", title: "Practice", attempts: mine.slice(0, 8) }] : [];
}

const day = (iso: string | null) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
};
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** A stored lesson artifact as the pane draws it; null for a body it cannot read. */
export function lessonOf(row: TutorArtifactRow): Artifact | null {
  const c = row.content ?? {};
  const head = { id: `made:${row.id}`, title: row.title || row.topic, storedId: row.id };
  switch (row.kind) {
    case "example": return { kind: "example", ...head, problem: text(c.problem), steps: list(c.steps) };
    case "trace": return { kind: "trace", ...head, code: text(c.code), steps: list(c.steps) };
    case "diagram": return { kind: "diagram", ...head, columns: list(c.columns), rows: list(c.rows), tracks: list(c.tracks) };
    case "sheet": return { kind: "sheet", ...head, takeaways: list(c.takeaways), columns: list(c.columns), rows: list(c.rows), traps: list(c.traps) };
    default: return null;
  }
}

/** The mistake log: one artifact when there is at least one wrong answer. */
export function mistakesOf(rows: readonly MistakeRow[]): Extract<Artifact, { kind: "mistakes" }>[] {
  if (rows.length === 0) return [];
  const items = rows.map((m) => ({ id: m.id, concept: m.concept, when: day(m.when), question: m.question, yours: m.yours, right: m.right, why: m.why }));
  return [{ kind: "mistakes", id: "mistakes", title: "Mistake log", items }];
}

export function savedOf(items: readonly SavedItem[]): Extract<Artifact, { kind: "saved" }>[] {
  return items.map((s) => ({ kind: "saved", id: `saved:${s.id}`, savedId: s.id, title: s.title || "Saved reply", content: s.content, createdAt: s.created_at }));
}

type Held = {
  base: string; cards: RawCard[]; notes: Note[]; guides: GuideCard[]; attempts: AttemptSummary[];
  made: TutorArtifactRow[]; mistakes: MistakeRow[]; saved: SavedItem[]; failed: string[];
};

/** What the course holds, read once per course (and again on `refresh`).
 *  `saved`: the student's saved replies too (the `saved_items` flag). */
export function useCourseArtifacts(userId: string | null | undefined, courseId: string | null, enabled = true, saved = false) {
  const [state, setState] = useState<Held | null>(null);
  const [nonce, setNonce] = useState(0);
  const base = `${userId ?? ""}|${courseId ?? ""}`;
  useEffect(() => {
    if (!enabled || !userId) return;
    let live = true;
    const failed: string[] = [];
    const read = <T,>(what: string, p: Promise<T>, empty: T) => p.catch(() => { failed.push(what); return empty; });
    const forCourse = <T,>(what: string, get: (cid: string) => Promise<T[]>) =>
      courseId ? read(what, get(courseId), [] as T[]) : Promise.resolve([] as T[]);
    Promise.all([
      read("flashcards", getFlashcards(userId).then((r) => (r.flashcards ?? []) as RawCard[]), [] as RawCard[]),
      forCourse("notes", (cid) => listNotes(userId, cid).then((r) => r.notes ?? [])),
      read("study guides", listGuides(userId).then((r) => r.guides ?? []), [] as GuideCard[]),
      read("practice", listAttempts(userId, { limit: ATTEMPTS_READ }).then((r) => r.attempts ?? []), [] as AttemptSummary[]),
      forCourse("artifacts", (cid) => listArtifacts(userId, cid).then((r) => r.artifacts ?? [])),
      forCourse("mistakes", (cid) => listMistakes(userId, cid).then((r) => r.mistakes ?? [])),
      saved ? forCourse("saved replies", (cid) => listSaved(userId, { courseId: cid }).then((r) => r.items ?? [])) : Promise.resolve([] as SavedItem[]),
    ]).then(([cards, notes, guides, attempts, made, mistakes, savedItems]) => {
      if (live) setState({ base, cards, notes, guides, attempts, made, mistakes, saved: savedItems, failed });
    });
    return () => { live = false; };
  }, [userId, courseId, enabled, saved, base, nonce]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  // a refresh keeps what is on screen until the new read lands
  const now = state && state.base === base ? state : null;
  return { data: now, loading: enabled && !now, refresh };
}

/** Everything the course holds, as artifacts (a failed read is simply absent). */
export function courseArtifactsOf(data: Partial<Omit<Held, "base" | "failed">> | null, courseId: string | null, concepts?: ReadonlySet<string>): Artifact[] {
  if (!data) return [];
  return [
    ...decksOf(data.cards ?? [], courseId), ...practiceOf(data.attempts ?? [], courseId, concepts),
    ...mistakesOf(data.mistakes ?? []), ...(data.made ?? []).map(lessonOf).filter((a): a is Artifact => a !== null),
    ...savedOf(data.saved ?? []), ...notesOf(data.notes ?? []), ...guidesOf(data.guides ?? [], courseId),
  ];
}
