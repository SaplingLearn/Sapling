"use client";
// What the course already holds, read as the Study hub reads it: the student's
// flashcards (one deck per topic), notes, study guides and quiz attempts; and
// from /api/learn/artifacts the lesson artifacts made for the course and the
// mistake log (§13 A154).
// The one write is `remove`: Delete in the pane, on a stored row. A failed
// read leaves its kind out (the pane never invents an artifact), and `failed`
// names which reads failed. Each kind
// follows its own section's flag (lib/artifactKinds.ts `hiddenBy`): while
// `hide_study` hides Study the backend 404s Flashcards and study guides,
// `hide_notetaker` the notes and `hide_quiz` the mistake log, so a hidden
// kind is not read at all (and is not a failure), and never shown.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { Card } from "@/components/flashcards/home/flashcardsModel";
import type { ArtifactKind } from "@/lib/artifactKinds";
import { useHiddenArtifactKinds } from "@/lib/useHiddenArtifactKinds";
import { getFlashcards, listNotes } from "@/lib/api";
import { listAttempts } from "@/lib/quiz/api";
import type { AttemptSummary } from "@/lib/quiz/types";
import { listGuides } from "@/lib/studyGuide/api";
import type { GuideCard } from "@/lib/studyGuide/types";
import type { Note } from "@/lib/types";
import type { Artifact } from "./model";
import { deleteArtifact, listArtifacts, listMistakes, type MistakeRow, type TutorArtifactRow } from "./api";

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

type Guide = Extract<Artifact, { kind: "guide" }>;
const guideOf = (g: GuideCard): Guide => ({ kind: "guide", id: `guide:${g.id}`, title: g.title, guideId: g.id, card: g });

/** The course's written guides, and the ones a chat made (`guide` reference
 *  rows), with their session, whatever their status: the reader writes a
 *  guide a chat just made when it is first opened. A reference to a guide
 *  Study no longer lists (deleted there, or not read) is left out. */
export function guidesOf(guides: readonly GuideCard[], courseId: string | null, rows: readonly TutorArtifactRow[] = []): Guide[] {
  const made = new Map(rows.filter((r) => r.kind === "guide").map((r) => [text(r.content?.guide_id), r]));
  return guides.filter((g) => !courseId || g.course_id === courseId).filter((g) => g.status === "ready" || made.has(g.id))
    .map((g) => {
      const ref = made.get(g.id);
      return ref ? { ...guideOf(g), sessionId: ref.session_id ?? null, storedId: ref.id } : guideOf(g);
    });
}

/** One practice artifact: a quiz run on `concepts` (a session's plan) with
 *  the attempts on them, or, with no concepts, the course's attempts alone
 *  (newest first; none: no artifact). */
export function practiceOf(attempts: readonly AttemptSummary[], courseId: string | null, concepts?: ReadonlySet<string>): Extract<Artifact, { kind: "practice" }>[] {
  const mine = attempts.filter((t) => (!courseId || t.course_id === courseId) && (!concepts || concepts.has(t.concept_node_id)));
  const conceptIds = [...(concepts ?? [])];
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

/** Which end a track's index 0 is at, as the writer may say it (`index_from`,
 *  `index_direction`, `index_order`); null when it does not say. */
export function indexFromOf(v: unknown): "left" | "right" | null {
  const word = text(v).trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (["right", "rtl", "right_to_left", "lsb_right", "from_right"].includes(word)) return "right";
  if (["left", "ltr", "left_to_right", "from_left"].includes(word)) return "left";
  return null;
}

type RawTrack = { label?: unknown; steps?: unknown; index_from?: unknown; index_direction?: unknown; index_order?: unknown };

/** A diagram's tracks, with where each one numbers from when the writer says. */
function tracksOf(v: unknown): Extract<Artifact, { kind: "diagram" }>["tracks"] {
  return list<RawTrack>(v).map((t) => ({
    label: text(t.label), steps: list(t.steps),
    indexFrom: indexFromOf(t.index_from ?? t.index_direction ?? t.index_order),
  }));
}

/** The comparison's own title (`table_title`, or `table.title`), if any. */
function tableTitleOf(c: Record<string, unknown>): string | null {
  const t = text(c.table_title).trim() || text((c.table as { title?: unknown } | null | undefined)?.title).trim();
  return t || null;
}

/** A stored lesson artifact as the pane draws it; null for a body it cannot read. */
export function lessonOf(row: TutorArtifactRow): Artifact | null {
  const c = row.content ?? {};
  const head = { id: `made:${row.id}`, title: row.title || row.topic, storedId: row.id, topic: row.topic, sessionId: row.session_id ?? null,
    general: text(c.source) === "general" };
  switch (row.kind) {
    case "example": return { kind: "example", ...head, problem: text(c.problem), steps: list(c.steps), result: text(c.result) || null };
    case "trace": return { kind: "trace", ...head, code: text(c.code), steps: list(c.steps), tags: tags(c.tags) };
    case "diagram": return { kind: "diagram", ...head, columns: list(c.columns), rows: list(c.rows), tracks: tracksOf(c.tracks), tableTitle: tableTitleOf(c) };
    case "sheet": return { kind: "sheet", ...head, takeaways: list(c.takeaways), columns: list(c.columns), rows: list(c.rows), traps: list(c.traps), template: template(c.template),
      trapsSource: text(c.traps_source) || null };
    default: return null;
  }
}

type Deck = Extract<Artifact, { kind: "flashcards" }>;

/** The pane's id of a stored row: `cards:<topic>` for a deck (the deck IS the
 *  student's cards on that topic), `guide:<id>` for a study guide (the guide
 *  IS Study's), `made:<id>` for everything else. */
export function artifactIdOf(row: Pick<TutorArtifactRow, "id" | "kind" | "content">): string {
  if (row.kind === "flashcards") return `cards:${text(row.content?.topic).trim() || "Cards"}`;
  return row.kind === "guide" ? `guide:${text(row.content?.guide_id)}` : `made:${row.id}`;
}

/** The decks with the chat-made `flashcards` references on them
 *  (docs/design/tutor-artifacts-in-chat.md): the reference's deck takes its
 *  title and session (the newest reference wins a topic asked for twice); a
 *  deck whose cards are not read yet (the list is refreshed after the make)
 *  is there with none. */
export function withDeckRefs(decks: readonly Deck[], rows: readonly TutorArtifactRow[]): Deck[] {
  const refs = rows.filter((r) => r.kind === "flashcards")
    .sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
  const byId = new Map(decks.map((d) => [d.id, d]));
  for (const r of refs) {
    const id = artifactIdOf(r);
    const topic = id.slice("cards:".length);
    const deck = byId.get(id) ?? { kind: "flashcards", id, title: "", topic, cards: [] };
    byId.set(id, { ...deck, title: r.title || `${topic} flashcards`, sessionId: r.session_id ?? null, storedId: r.id });
  }
  return [...byId.values()];
}

/** A chat-made `practice` reference as the pane's practice set: a quiz on the
 *  concept it names (the pane's run writes the questions when it is opened),
 *  with the course's attempts on it. */
export function practiceRefOf(row: TutorArtifactRow, attempts: readonly AttemptSummary[]): Extract<Artifact, { kind: "practice" }> {
  const ids = list<unknown>(row.content?.concept_ids).filter((x): x is string => typeof x === "string" && x !== "");
  const on = new Set(ids);
  const mine = attempts.filter((t) => t.course_id === row.course_id && on.has(t.concept_node_id));
  return { kind: "practice", id: artifactIdOf(row), title: row.title || `Practice: ${text(row.content?.concept_name)}`,
    conceptIds: ids, attempts: mine.slice(0, 8), sessionId: row.session_id ?? null, storedId: row.id };
}

/** The mistake log: one artifact when there is at least one wrong answer. */
export function mistakesOf(rows: readonly MistakeRow[]): Extract<Artifact, { kind: "mistakes" }>[] {
  if (rows.length === 0) return [];
  const items = rows.map((m) => ({ id: m.id, concept: m.concept, when: day(m.when), question: m.question, yours: m.yours, right: m.right, why: m.why, source: m.source ?? null }));
  return [{ kind: "mistakes", id: "mistakes", title: "Mistake log", items }];
}

type Held = {
  /** The kinds whose section is hidden (`hide_quiz`, `hide_study`, …): never read, never shown. */
  hidden: ReadonlySet<ArtifactKind>;
  base: string; cards: RawCard[]; notes: Note[]; guides: GuideCard[]; attempts: AttemptSummary[];
  made: TutorArtifactRow[]; mistakes: MistakeRow[]; failed: string[];
};

/** What the course holds, read once per course (and again on `refresh`). */
export function useCourseArtifacts(userId: string | null | undefined, courseId: string | null) {
  const [state, setState] = useState<Held | null>(null);
  const [nonce, setNonce] = useState(0);
  const hidden = useHiddenArtifactKinds();
  const base = `${userId ?? ""}|${courseId ?? ""}|${[...hidden].join(",")}`;
  useEffect(() => {
    if (!userId) return;
    let live = true;
    const shown = (k: ArtifactKind) => !hidden.has(k);
    const failed: string[] = [];
    const read = <T,>(what: string, p: Promise<T>, empty: T) => p.catch(() => { failed.push(what); return empty; });
    const forCourse = <T,>(what: string, get: (cid: string) => Promise<T[]>) =>
      courseId ? read(what, get(courseId), [] as T[]) : Promise.resolve([] as T[]);
    Promise.all([
      shown("flashcards") ? read("flashcards", getFlashcards(userId).then((r) => (r.flashcards ?? []) as RawCard[]), [] as RawCard[]) : [],
      shown("notes") ? forCourse("notes", (cid) => listNotes(userId, cid).then((r) => r.notes ?? [])) : [],
      shown("guide") ? read("study guides", listGuides(userId).then((r) => r.guides ?? []), [] as GuideCard[]) : [],
      shown("practice") ? read("practice", listAttempts(userId, { limit: ATTEMPTS_READ }).then((r) => r.attempts ?? []), [] as AttemptSummary[]) : [],
      forCourse("artifacts", (cid) => listArtifacts(userId, cid).then((r) => r.artifacts ?? [])),
      shown("mistakes") ? forCourse("mistakes", (cid) => listMistakes(userId, cid).then((r) => r.mistakes ?? [])) : [],
    ]).then(([cards, notes, guides, attempts, made, mistakes]) => {
      if (live) setState({ hidden, base, cards, notes, guides, attempts, made, mistakes, failed });
    });
    return () => { live = false; };
  }, [userId, courseId, base, nonce, hidden]);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  // Rows deleted here: gone from the lists at once, put back if the delete fails.
  // Removing a row removes every row the pane shows as the same artifact: a
  // deck (or a guide) asked for in several chats has a reference row per ask.
  const [removed, setRemoved] = useState<ReadonlySet<string>>(NO_IDS);
  const made = state?.made;
  const remove = useCallback(async (rowId: string) => {
    if (!userId) return;
    const row = made?.find((r) => r.id === rowId);
    const ids = row ? made!.filter((r) => artifactIdOf(r) === artifactIdOf(row)).map((r) => r.id) : [rowId];
    setRemoved((s) => { const next = new Set(s); ids.forEach((id) => next.add(id)); return next; });
    const results = await Promise.allSettled(ids.map((id) => deleteArtifact(userId, id)));
    const failed = ids.filter((_, i) => results[i].status === "rejected");
    if (failed.length === 0) return;
    setRemoved((s) => { const next = new Set(s); failed.forEach((id) => next.delete(id)); return next; });
    throw (results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason;
  }, [userId, made]);
  // a refresh keeps what is on screen until the new read lands
  const now = state && state.base === base ? state : null;
  const data = useMemo(() => (now && removed.size > 0 ? { ...now, made: now.made.filter((r) => !removed.has(r.id)) } : now), [now, removed]);
  return { data, loading: !now, refresh, remove, removed };
}

const NO_IDS: ReadonlySet<string> = new Set();

/** Everything the course holds, as artifacts (a failed read is simply absent).
 *  `made` rows are the stored lessons and the chat-made references (a deck,
 *  a practice set, a study guide). A kind in `hidden` is left out, whatever was read. */
export function courseArtifactsOf(data: Partial<Omit<Held, "base" | "failed">> | null, courseId: string | null, concepts?: ReadonlySet<string>): Artifact[] {
  if (!data) return [];
  const hidden = data.hidden ?? new Set<ArtifactKind>();
  const made = (data.made ?? []).filter((r) => !hidden.has(r.kind as ArtifactKind));
  const attempts = data.attempts ?? [];
  const decks = decksOf(data.cards ?? [], courseId);
  const all: Artifact[] = [
    ...withDeckRefs(decks, made), ...practiceOf(attempts, courseId, concepts),
    ...made.filter((r) => r.kind === "practice").map((r) => practiceRefOf(r, attempts)),
    ...mistakesOf(data.mistakes ?? []), ...made.map(lessonOf).filter((a): a is Artifact => a !== null),
    ...notesOf(data.notes ?? []), ...guidesOf(data.guides ?? [], courseId, made),
  ];
  return all.filter((a) => !hidden.has(a.kind));
}
