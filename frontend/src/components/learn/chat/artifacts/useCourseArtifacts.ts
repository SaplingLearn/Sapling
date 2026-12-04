"use client";
// What the course already holds, read as the Study hub reads it: the student's
// flashcards (one deck per topic), notes, study guides and quiz attempts; and
// from /api/learn/artifacts the lesson artifacts made for the course and the
// mistake log (§13 A154).
// Nothing here writes; a failed read leaves its kind out (the pane never
// invents an artifact), and `failed` names which reads failed. While
// `hide_study` hides Study the backend 404s Flashcards and study guides, so
// those two are not read at all (and are not a failure).
import { useCallback, useEffect, useState } from "react";
import type { Card } from "@/components/flashcards/home/flashcardsModel";
import { useFlag } from "@/context/FlagsContext";
import { useStudyNavShown } from "../../../useRetentionNav";
import { getFlashcards, listNotes } from "@/lib/api";
import { listAttempts } from "@/lib/quiz/api";
import type { AttemptSummary } from "@/lib/quiz/types";
import { listGuides } from "@/lib/studyGuide/api";
import type { GuideCard } from "@/lib/studyGuide/types";
import type { Note } from "@/lib/types";
import type { Artifact } from "./model";
import { listArtifacts, listMistakes, type MistakeRow, type TutorArtifactRow } from "./api";

/** How many recent quiz attempts the practice artifact reads. */
const ATTEMPTS_READ = 50;

type RawCard = { id: string; topic?: string | null; course_id?: string | null; front?: string; back?: string; due_at?: string | null };

export function decksOf(cards: readonly RawCard[], courseId: string | null): Extract<Artifact, { kind: "flashcards" }>[] {
  const byTopic = new Map<string, Card[]>();
  for (const c of cards) {
    if (courseId && c.course_id && c.course_id !== courseId) continue;
    const topic = (c.topic ?? "").trim() || "Cards";
    const list = byTopic.get(topic) ?? [];
    list.push({ id: c.id, course_id: c.course_id ?? null, front: c.front ?? "", back: c.back ?? "", topic, due_at: c.due_at ?? null });
    byTopic.set(topic, list);
  }
  return [...byTopic.entries()].map(([topic, list]) => ({ kind: "flashcards", id: `cards:${topic}`, title: `${topic} flashcards`, topic, cards: list }));
}

export function notesOf(notes: readonly Note[]): Extract<Artifact, { kind: "notes" }>[] {
  return notes.map((n) => ({ kind: "notes", id: `note:${n.id}`, title: n.title || "Untitled note", noteId: n.id, summary: n.last_summary, body: n.body, updatedAt: n.updated_at }));
}

export function guidesOf(guides: readonly GuideCard[], courseId: string | null): Extract<Artifact, { kind: "guide" }>[] {
  return guides.filter((g) => !courseId || g.course_id === courseId).filter((g) => g.status === "ready")
    .map((g) => ({ kind: "guide", id: `guide:${g.id}`, title: g.title, guideId: g.id, card: g }));
}

/** One practice artifact: a quiz run on `concepts` (a session's plan) with
 *  the attempts on them, or, with no concepts, the course's attempts alone
 *  (newest first; none: no artifact). `canRun` false (`hide_quiz`, whose
 *  generate the backend 404s): the attempts alone. */
export function practiceOf(attempts: readonly AttemptSummary[], courseId: string | null, concepts?: ReadonlySet<string>, canRun = true): Extract<Artifact, { kind: "practice" }>[] {
  const mine = attempts.filter((t) => (!courseId || t.course_id === courseId) && (!concepts || concepts.has(t.concept_node_id)));
  const conceptIds = canRun ? [...(concepts ?? [])] : [];
  if (conceptIds.length === 0 && mine.length === 0) return [];
  return [{ kind: "practice", id: "practice", title: "Practice", conceptIds, attempts: mine.slice(0, 8) }];
}

const day = (iso: string | null) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "";
};
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** Line tags as stored ({"<line>": label}); anything else is none. */
function tags(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return {};
  return Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string" && e[1] !== ""));
}

/** A cheat sheet's template block, or null when it has none (or no code). */
function template(v: unknown): { title: string; code: string; tags: Record<string, string> } | null {
  if (!v || typeof v !== "object") return null;
  const t = v as Record<string, unknown>;
  return text(t.code) ? { title: text(t.title), code: text(t.code), tags: tags(t.tags) } : null;
}

/** A stored lesson artifact as the pane draws it; null for a body it cannot read. */
export function lessonOf(row: TutorArtifactRow): Artifact | null {
  const c = row.content ?? {};
  const head = { id: `made:${row.id}`, title: row.title || row.topic, storedId: row.id, topic: row.topic, sessionId: row.session_id ?? null };
  switch (row.kind) {
    case "example": return { kind: "example", ...head, problem: text(c.problem), steps: list(c.steps), result: text(c.result) || null };
    case "trace": return { kind: "trace", ...head, code: text(c.code), steps: list(c.steps), tags: tags(c.tags) };
    case "diagram": return { kind: "diagram", ...head, columns: list(c.columns), rows: list(c.rows), tracks: list(c.tracks) };
    case "sheet": return { kind: "sheet", ...head, takeaways: list(c.takeaways), columns: list(c.columns), rows: list(c.rows), traps: list(c.traps), template: template(c.template) };
    default: return null;
  }
}

/** The mistake log: one artifact when there is at least one wrong answer. */
export function mistakesOf(rows: readonly MistakeRow[]): Extract<Artifact, { kind: "mistakes" }>[] {
  if (rows.length === 0) return [];
  const items = rows.map((m) => ({ id: m.id, concept: m.concept, when: day(m.when), question: m.question, yours: m.yours, right: m.right, why: m.why, source: m.source ?? null }));
  return [{ kind: "mistakes", id: "mistakes", title: "Mistake log", items }];
}

type Held = {
  /** Quiz is shown (`hide_quiz` off): practice can run. */
  quiz: boolean;
  base: string; cards: RawCard[]; notes: Note[]; guides: GuideCard[]; attempts: AttemptSummary[];
  made: TutorArtifactRow[]; mistakes: MistakeRow[]; failed: string[];
};

/** What the course holds, read once per course (and again on `refresh`). */
export function useCourseArtifacts(userId: string | null | undefined, courseId: string | null) {
  const [state, setState] = useState<Held | null>(null);
  const [nonce, setNonce] = useState(0);
  const study = useStudyNavShown();
  const quiz = useFlag("hide_quiz") !== "on";
  const base = `${userId ?? ""}|${courseId ?? ""}|${study ? "study" : ""}`;
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const failed: string[] = [];
    const read = <T,>(what: string, p: Promise<T>, empty: T) => p.catch(() => { failed.push(what); return empty; });
    const forCourse = <T,>(what: string, get: (cid: string) => Promise<T[]>) =>
      courseId ? read(what, get(courseId), [] as T[]) : Promise.resolve([] as T[]);
    Promise.all([
      study ? read("flashcards", getFlashcards(userId).then((r) => (r.flashcards ?? []) as RawCard[]), [] as RawCard[]) : [],
      forCourse("notes", (cid) => listNotes(userId, cid).then((r) => r.notes ?? [])),
      study ? read("study guides", listGuides(userId).then((r) => r.guides ?? []), [] as GuideCard[]) : [],
      read("practice", listAttempts(userId, { limit: ATTEMPTS_READ }).then((r) => r.attempts ?? []), [] as AttemptSummary[]),
      forCourse("artifacts", (cid) => listArtifacts(userId, cid).then((r) => r.artifacts ?? [])),
      forCourse("mistakes", (cid) => listMistakes(userId, cid).then((r) => r.mistakes ?? [])),
    ]).then(([cards, notes, guides, attempts, made, mistakes]) => {
      if (live) setState({ quiz, base, cards, notes, guides, attempts, made, mistakes, failed });
    });
    return () => { live = false; };
  }, [userId, courseId, base, nonce, study, quiz]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  // a refresh keeps what is on screen until the new read lands
  const now = state && state.base === base ? state : null;
  return { data: now, loading: !now, refresh };
}

/** Everything the course holds, as artifacts (a failed read is simply absent). */
export function courseArtifactsOf(data: Partial<Omit<Held, "base" | "failed">> | null, courseId: string | null, concepts?: ReadonlySet<string>): Artifact[] {
  if (!data) return [];
  return [
    ...decksOf(data.cards ?? [], courseId), ...practiceOf(data.attempts ?? [], courseId, concepts, data.quiz !== false),
    ...mistakesOf(data.mistakes ?? []), ...(data.made ?? []).map(lessonOf).filter((a): a is Artifact => a !== null),
    ...notesOf(data.notes ?? []), ...guidesOf(data.guides ?? [], courseId),
  ];
}
