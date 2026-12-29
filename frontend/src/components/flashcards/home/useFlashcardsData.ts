"use client";
/**
 * The Flashcards page's reads, one hook per source, through the read cache
 * (lib/readCache.ts): each is keyed by user, term and course, so a switch
 * never shows the previous one's answer while the new one is in flight, and a
 * revisit paints the last one at once.
 *
 *   cards ......... getFlashcards(userId, undefined, semester)
 *   concepts ...... getGraph(userId, semester) + getTopicChecklist (the Study
 *                   hub's roadmap, built by the hub's own functions)
 *   exams ......... getAllAssignments
 *   saved sets .... lib/flashcardSetsApi (this course's; every other
 *                   course's in useOtherCourses.ts)
 *
 * The outline is only READ here. Generating or refreshing it stays the Study
 * hub's job (it calls a model and is rate-limited).
 */
import React from "react";
import { humanizeError } from "@/lib/errorMessage";
import {
  createFlashcardSet,
  deleteFlashcardSet,
  updateFlashcardSet,
  type FlashcardSet,
  type FlashcardSetPatch,
  type NewFlashcardSet,
} from "@/lib/flashcardSetsApi";
import { peekCached, setCached, useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import type { AssessmentConcepts, ChecklistTopic } from "@/lib/topicChecklistApi";
import { useToast } from "../../ToastProvider";
import { categoriesFromChecklist, conceptsForCourse, type Concept } from "../../study/studyModel";
import { examsForCourse, type Card, type ExamRef } from "./flashcardsModel";

// ── cards ────────────────────────────────────────────────────────────────────

export interface CardsState {
  cards: Card[];
  /** The load for this term has answered (or failed). */
  loaded: boolean;
  loading: boolean;
  /** The last load failed: what is shown is not the student's real deck. */
  failed: boolean;
  /** "Now" for due dates, as of the last load. */
  now: number;
  /** Re-reads the list; resolves with it, or null when it failed or a newer
   *  read took over. */
  reload: () => Promise<Card[] | null>;
}

/**
 * The student's cards for the active term, through the read cache
 * (lib/readCache.ts). Fetches gate on `semesterReady` so a stored term never
 * double-fetches (#141); the key carries the term, so after a switch the list
 * reads as not loaded until the new term's answers, never as the old term's
 * cards. A failed re-read keeps the list it could not replace, flagged.
 */
export function useCards(userId: string, semester: string, semesterReady: boolean, fixedNow?: Date): CardsState {
  const spec = userId && semesterReady ? reads.flashcards(userId, semester) : null;
  const read = useRead(spec);
  const [now, setNow] = React.useState(() => fixedNow?.getTime() ?? Date.now());
  const key = spec?.key ?? null;
  const { reload: reread } = read;

  const reload = React.useCallback(async (): Promise<Card[] | null> => {
    if (!key) return null;
    await reread();
    setNow(fixedNow?.getTime() ?? Date.now());
    return (peekCached<{ flashcards: Card[] }>(key)?.flashcards ?? null);
  }, [key, reread, fixedNow]);

  const cards = React.useMemo<Card[]>(() => read.data?.flashcards ?? [], [read.data]);
  return {
    cards,
    loaded: read.data !== undefined || read.error !== undefined,
    loading: read.refreshing,
    failed: read.error !== undefined,
    now,
    reload,
  };
}

// ── concepts ─────────────────────────────────────────────────────────────────

export interface CourseConcepts {
  concepts: Concept[];
  /** The course's topic checklist (which concepts each exam covers). */
  outline: ChecklistTopic[];
  /** Which concepts (by id) each exam covers. */
  links: AssessmentConcepts;
  /** Both reads have answered for this course (or there is no course). */
  ready: boolean;
}

/** The course's concepts in the Study hub's roadmap groups. */
export function useCourseConcepts(
  userId: string,
  courseId: string,
  semester: string,
  semesterReady: boolean,
  today: Date,
): CourseConcepts {
  const toast = useToast();
  const hasCourse = !!courseId;
  const u = userId && semesterReady ? userId : null;
  // The graph is the student's whole term, so it is read once per term and
  // filtered per course below.
  const graphRead = useRead(u && hasCourse ? reads.graph(u, semester) : null);
  // A course with no outline (or a failed read) answers with nothing to
  // place: the columns fall back to the hub's prerequisite layers.
  const outlineRead = useRead(u && hasCourse ? reads.topicChecklist(u, courseId, semester) : null);
  const graphFailed = graphRead.data === undefined && graphRead.error !== undefined;

  React.useEffect(() => {
    if (!graphFailed) return;
    console.error("flashcards graph load failed", graphRead.error);
    toast.error(humanizeError(graphRead.error, "Couldn't load your concepts."));
  }, [graphFailed, graphRead.error, toast]);

  const graph = React.useMemo(
    () => graphRead.data ?? (graphFailed ? { nodes: [], edges: [] } : null),
    [graphRead.data, graphFailed],
  );
  const outlineSettled = outlineRead.data !== undefined || outlineRead.error !== undefined;
  const topics = React.useMemo<ChecklistTopic[]>(() => outlineRead.data?.topics ?? [], [outlineRead.data]);
  const concepts = React.useMemo(
    () => (graph && outlineSettled
      ? conceptsForCourse(graph.nodes || [], graph.edges || [], courseId, today, categoriesFromChecklist(topics))
      : []),
    [graph, outlineSettled, topics, courseId, today],
  );
  return { concepts, outline: topics, links: outlineRead.data?.assessment_concepts ?? NO_LINKS, ready: !hasCourse || (!!graph && outlineSettled) };
}

const NO_LINKS: AssessmentConcepts = {};

// ── exams ────────────────────────────────────────────────────────────────────

/** The course's dated exams and quizzes. A failed read just leaves none. */
export function useCourseExams(userId: string, courseId: string): ExamRef[] {
  const read = useRead(userId ? reads.allAssignments(userId) : null);
  return React.useMemo(() => examsForCourse(read.data?.assignments ?? [], courseId), [read.data, courseId]);
}

// ── saved sets ───────────────────────────────────────────────────────────────

export interface SetsState {
  /** null: not loaded, or the list could not be read (the shelf is left out). */
  sets: FlashcardSet[] | null;
  /** The list has answered for this course, or failed, or there is no course. */
  settled: boolean;
  /** Each write toasts its own failure and resolves null/false. */
  create: (set: Omit<NewFlashcardSet, "course_id">) => Promise<FlashcardSet | null>;
  update: (setId: string, patch: FlashcardSetPatch) => Promise<FlashcardSet | null>;
  remove: (setId: string) => Promise<boolean>;
}

export function useFlashcardSets(userId: string, courseId: string): SetsState {
  const toast = useToast();
  // Not worth a toast when the list fails: the page works without its shelf.
  const spec = userId && courseId ? reads.flashcardSets(userId, courseId) : null;
  const read = useRead(spec);
  const key = spec?.key ?? null;

  /** Applies a write to the list for the course it was made on, so a write
   *  that answers after the page has moved to another course changes only
   *  that course's (cached) list. (The list of every course, the page's "Other
   *  courses", is re-read after a write: lib/readCacheRules.ts.) */
  const patch = React.useCallback((change: (sets: FlashcardSet[]) => FlashcardSet[]) => {
    if (key) setCached<{ sets: FlashcardSet[] }>(key, prev => ({ sets: change(prev?.sets ?? []) }));
  }, [key]);

  const create = React.useCallback(async (set: Omit<NewFlashcardSet, "course_id">) => {
    try {
      const r = await createFlashcardSet(userId, { ...set, course_id: courseId });
      patch(sets => [r.set, ...sets.filter(s => s.id !== r.set.id)]);
      return r.set;
    } catch (err) {
      console.error("flashcard set save failed", err);
      toast.error(humanizeError(err, "Couldn't save that set."));
      return null;
    }
  }, [userId, courseId, patch, toast]);

  const update = React.useCallback(async (setId: string, change: FlashcardSetPatch) => {
    try {
      const r = await updateFlashcardSet(userId, setId, change);
      patch(sets => sets.map(s => (s.id === setId ? r.set : s)));
      return r.set;
    } catch (err) {
      console.error("flashcard set update failed", err);
      toast.error(humanizeError(err, "Couldn't save that set."));
      return null;
    }
  }, [userId, patch, toast]);

  const remove = React.useCallback(async (setId: string) => {
    try {
      await deleteFlashcardSet(userId, setId);
      patch(sets => sets.filter(s => s.id !== setId));
      return true;
    } catch (err) {
      console.error("flashcard set delete failed", err);
      toast.error(humanizeError(err, "Couldn't delete that set."));
      return false;
    }
  }, [userId, patch, toast]);

  return {
    sets: read.data?.sets ?? null,
    settled: !courseId || read.data !== undefined || read.error !== undefined,
    create, update, remove,
  };
}
