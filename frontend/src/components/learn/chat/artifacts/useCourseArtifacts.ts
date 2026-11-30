"use client";
// What the course already holds, read as the Study hub reads it: the student's
// flashcards (one deck per topic), notes, study guides and quiz attempts.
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

export function useCourseArtifacts(userId: string | null | undefined, courseId: string | null, enabled = true) {
  const [state, setState] = useState<{ base: string; cards: RawCard[]; notes: Note[]; guides: GuideCard[]; attempts: AttemptSummary[]; failed: string[] } | null>(null);
  const [nonce, setNonce] = useState(0);
  const base = `${userId ?? ""}|${courseId ?? ""}`;
  useEffect(() => {
    if (!enabled || !userId) return;
    let live = true;
    const failed: string[] = [];
    const read = <T,>(what: string, p: Promise<T>, empty: T) => p.catch(() => { failed.push(what); return empty; });
    Promise.all([
      read("flashcards", getFlashcards(userId).then((r) => (r.flashcards ?? []) as RawCard[]), [] as RawCard[]),
      read("notes", courseId ? listNotes(userId, courseId).then((r) => r.notes ?? []) : Promise.resolve([] as Note[]), [] as Note[]),
      read("study guides", listGuides(userId).then((r) => r.guides ?? []), [] as GuideCard[]),
      read("practice", listAttempts(userId, { limit: ATTEMPTS_READ }).then((r) => r.attempts ?? []), [] as AttemptSummary[]),
    ]).then(([cards, notes, guides, attempts]) => { if (live) setState({ base, cards, notes, guides, attempts, failed }); });
    return () => { live = false; };
  }, [userId, courseId, enabled, base, nonce]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  // a refresh keeps what is on screen until the new read lands
  const now = state && state.base === base ? state : null;
  return { data: now, loading: enabled && !now, refresh };
}

/** Everything the course holds, as artifacts (a failed read is simply absent). */
export function courseArtifactsOf(data: { cards: RawCard[]; notes: Note[]; guides: GuideCard[]; attempts: AttemptSummary[] } | null, courseId: string | null, concepts?: ReadonlySet<string>): Artifact[] {
  if (!data) return [];
  return [...decksOf(data.cards, courseId), ...practiceOf(data.attempts, courseId, concepts), ...notesOf(data.notes), ...guidesOf(data.guides, courseId)];
}
