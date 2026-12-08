"use client";
/**
 * The Study hub's reads, one hook per lifetime. Each drops a reply that lands
 * after its inputs changed, so a course or term switch never shows the
 * previous one's answer.
 *
 *   concepts/edges ..... getGraph(userId, semester)          useConceptGraph
 *   flashcards ......... getFlashcards(userId, -, semester)  useConceptGraph
 *   exams/deadlines .... getAllAssignments                   useStudyRecords
 *   quiz history ....... listAttempts + fetchQuizV2History   useStudyRecords
 *   study guides ....... listGuides                          useStudyRecords
 *   daily minutes/goal . getStudyDaily / setStudyDailyGoal   useStudyRecords
 *   learner-next ....... getStudyNext (W8.3)                 useStudyNext
 *   course outline ..... getTopicChecklist (+ refresh)       useCourseOutline
 */
import React from "react";
import {
  getAllAssignments,
  getFlashcards,
  getGraph,
  type Assignment,
} from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import { listAttempts } from "@/lib/quiz/api";
import type { AttemptSummary } from "@/lib/quiz/types";
import { fetchQuizV2History } from "@/lib/quizV2/api";
import { QUIZ_V2_HISTORY_LIMIT } from "@/lib/quizV2/history";
import type { QuizV2HistoryRow } from "@/lib/quizV2/types";
import { getStudyDaily, getStudyNext, setStudyDailyGoal, type StudyDaily, type StudyNext } from "@/lib/studyApi";
import { listGuides } from "@/lib/studyGuide/api";
import type { GuideCard } from "@/lib/studyGuide/types";
import { getTopicChecklist, refreshTopicChecklist, type AssessmentConcepts, type ChecklistTopic, type TopicChecklist } from "@/lib/topicChecklistApi";
import { useLatestRequest } from "@/lib/useLatestRequest";
import { useToast } from "../ToastProvider";
import { GOAL_MAX, GOAL_MIN } from "./dailyGoalModel";
import type { FlashcardRow } from "./hubModel";

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- getGraph is untyped (any[])
export type StudyGraph = { nodes: any[]; edges: any[] };

/**
 * The term's knowledge graph and flashcards. `graph` is null until the first
 * answer; a failed read answers with an empty graph (and says so), so the hub
 * shows its "no concepts" state rather than a skeleton that never resolves.
 */
export function useConceptGraph(
  userId: string,
  semester: string,
  semesterReady: boolean,
): { graph: StudyGraph | null; cards: FlashcardRow[] } {
  const toast = useToast();
  const [graph, setGraph] = React.useState<StudyGraph | null>(null);
  const [cards, setCards] = React.useState<FlashcardRow[]>([]);

  React.useEffect(() => {
    if (!userId || !semesterReady) return;
    let live = true;
    getGraph(userId, semester || undefined)
      .then(r => { if (live) setGraph({ nodes: r.nodes || [], edges: r.edges || [] }); })
      .catch(err => {
        if (!live) return;
        console.error("study graph load failed", err);
        setGraph({ nodes: [], edges: [] });
        toast.error(humanizeError(err, "Couldn't load your concepts."));
      });
    getFlashcards(userId, undefined, semester || undefined)
      .then(r => { if (live) setCards(r.flashcards || []); })
      .catch(err => console.error("study flashcards load failed", err));
    return () => { live = false; };
  }, [userId, semester, semesterReady, toast]);

  return { graph, cards };
}

export interface StudyRecords {
  assignments: Assignment[];
  /** Re-reads the dated work (after the Exams and Deadlines editor writes). */
  reloadAssignments: () => Promise<void>;
  /** The older quiz's attempts (the Tutor's quizzes still make them). */
  attempts: AttemptSummary[];
  /** Finished quiz v2 sessions: the quizzes taken from the Quiz page. */
  quizSessions: QuizV2HistoryRow[];
  guides: GuideCard[];
  /** null until it loads (or when it failed). */
  daily: StudyDaily | null;
  /** Persist a new daily goal; resolves true when it saved. */
  saveGoal: (minutes: number) => Promise<boolean>;
}

/** What the student has on record across terms: dated work, quizzes (both
 *  kinds), study guides and daily minutes. None of it is semester-scoped.
 *  Each read fails on its own: one that does leaves its list empty and the
 *  others as they are. */
export function useStudyRecords(userId: string): StudyRecords {
  const toast = useToast();
  const [assignments, setAssignments] = React.useState<Assignment[]>([]);
  const [attempts, setAttempts] = React.useState<AttemptSummary[]>([]);
  const [quizSessions, setQuizSessions] = React.useState<QuizV2HistoryRow[]>([]);
  const [guides, setGuides] = React.useState<GuideCard[]>([]);
  const [daily, setDaily] = React.useState<StudyDaily | null>(null);

  // Latest read wins: the first load can still be in flight when a save
  // re-reads the list, and must not land on top of the newer answer.
  const assignmentReads = useLatestRequest();
  const reloadAssignments = React.useCallback(async () => {
    if (!userId) return;
    const read = assignmentReads.begin();
    try {
      const r = await getAllAssignments(userId);
      if (read.isCurrent()) setAssignments(r.assignments || []);
    } catch (err) {
      console.error("study assignments load failed", err);
    }
  }, [userId, assignmentReads]);

  React.useEffect(() => {
    if (!userId) return;
    let live = true;
    reloadAssignments();
    listAttempts(userId, { limit: 100 })
      .then(r => { if (live) setAttempts(r.attempts || []); })
      .catch(err => console.error("study quiz history load failed", err));
    // Awaited inside a try, so nothing this read does (a rejection or a
    // throw) reaches the reads beside it.
    void (async () => {
      try {
        const r = await fetchQuizV2History(userId, { limit: QUIZ_V2_HISTORY_LIMIT });
        if (live) setQuizSessions(r.sessions || []);
      } catch (err) {
        console.error("study quiz v2 history load failed", err);
      }
    })();
    listGuides(userId)
      .then(r => { if (live) setGuides(r.guides || []); })
      .catch(err => console.error("study guides load failed", err));
    getStudyDaily(userId)
      .then(r => { if (live) setDaily(r); })
      .catch(err => console.error("study daily load failed", err));
    return () => { live = false; };
  }, [userId, reloadAssignments]);

  const saveGoal = React.useCallback(async (minutes: number): Promise<boolean> => {
    const valid = Number.isFinite(minutes) && minutes >= GOAL_MIN && minutes <= GOAL_MAX;
    if (!userId || !valid) {
      toast.warn(`Pick a goal between ${GOAL_MIN} and ${GOAL_MAX} minutes.`);
      return false;
    }
    try {
      const r = await setStudyDailyGoal(userId, minutes);
      // With no daily read to merge into (it failed), the saved goal still has
      // to show: an empty week under the goal that was just set.
      setDaily(d => ({ ...(d ?? { today: "", days: [] }), goal_minutes: r.goal_minutes }));
      return true;
    } catch (err) {
      console.error("daily goal save failed", err);
      toast.error(humanizeError(err, "Couldn't save your daily goal."));
      return false;
    }
  }, [userId, toast]);

  return { assignments, reloadAssignments, attempts, quizSessions, guides, daily, saveGoal };
}

/**
 * The selected course's topic checklist, which names the roadmap columns and
 * says which concepts each exam covers. `[]` means "asked, nothing usable":
 * the roadmap falls back to layers and readiness to the whole course.
 *
 * The outline is per course, so it reloads with the course dropdown. A course
 * with no enrollment or no generated checklist answers with nothing to place,
 * which is not an error the student needs to see.
 *
 * The hub is also what GENERATES the outline: when the read says the course
 * has material the saved outline does not reflect (`needs_refresh`), it asks
 * for a refresh and swaps the result in when it lands. What the read returned
 * shows meanwhile and stays if the refresh fails (it is rate-limited and calls
 * a model), silently. One attempt per course and semester: `refreshes` keeps
 * each, so coming back to a course whose refresh is still running picks up
 * that one instead of starting another. An attempt that has already FINISHED
 * is never applied over a later read, which is at least as new as it.
 *
 * `reload(courseId)` is for when the course's evidence changed under the page
 * (an exam added or removed): it forgets that course's attempt, so the outline
 * may be generated again, and re-reads the selected course. What is on screen
 * stays until the new answer lands.
 *
 * `ready` is whether the outline in hand is the SELECTED course's. It is
 * DERIVED, not a flag an effect sets: the course id changes during render and
 * effects run after it, so a flag would still read `true` for the one render
 * where the new course is paired with the previous course's outline — long
 * enough to draw the whole roadmap under the layer fallback, which is the bug
 * it is here to prevent. Comparing the key the last read settled for against
 * the key being rendered cannot be late. The graph is loaded per SEMESTER, so
 * it survives a course switch and the hub has concepts before categories.
 * A `reload` of the course already shown keeps `ready` true: that one
 * deliberately leaves what is on screen until the new answer lands.
 *
 * The topics and the key they were read for are ONE state. Kept apart, the
 * topics were cleared on a switch while the key stayed, so going A, B, then
 * back to A before B's read settled read as ready with A's outline gone.
 */
type OutlineRefresh = { settled: boolean; read: Promise<OutlineRead | null> };
/** What one read gives the hub: the topics, and each exam's concepts. */
type OutlineRead = { topics: ChecklistTopic[]; links: AssessmentConcepts };
/** An outline in hand, and the key whose read it is ("" for none). */
type ShownOutline = OutlineRead & { key: string };
const NO_OUTLINE: ShownOutline = { key: "", topics: [], links: {} };
const outlineRead = (r: TopicChecklist): OutlineRead => ({ topics: r.topics || [], links: r.assessment_concepts || {} });

export function useCourseOutline(
  userId: string,
  cid: string,
  semester: string,
  semesterReady: boolean,
): { outline: ChecklistTopic[]; links: AssessmentConcepts; ready: boolean; reload: (courseId: string) => void } {
  const [shown, setShown] = React.useState<ShownOutline>(NO_OUTLINE);
  const [reads, setReads] = React.useState(0);
  const refreshes = React.useRef(new Map<string, OutlineRefresh>());
  /** What this render is for; `ready` and the effect agree by construction. */
  const key = userId && cid && semesterReady ? `${userId}|${cid}|${semester}` : "";

  React.useEffect(() => {
    if (!userId || !cid || !semesterReady) { setShown(NO_OUTLINE); return; }
    // Latest request wins: a course or semester change, or a reload, drops
    // everything the previous read still has in flight, its refresh included.
    let live = true;
    const sem = semester || undefined;
    /** The course's one refresh attempt, if it can still add to this read:
     *  started now, or already under way. null once it has finished. */
    const pendingRefresh = (): Promise<OutlineRead | null> | null => {
      const started = refreshes.current.get(key);
      if (started) return started.settled ? null : started.read;
      const attempt: OutlineRefresh = {
        settled: false,
        read: refreshTopicChecklist(userId, cid, sem)
          .then(
            outlineRead,
            err => { console.error("study checklist refresh failed", err); return null; },
          )
          .then(read => { attempt.settled = true; return read; }),
      };
      refreshes.current.set(key, attempt);
      return attempt.read;
    };
    getTopicChecklist(userId, cid, sem)
      .then(r => {
        if (!live) return;
        setShown({ key, ...outlineRead(r) });
        if (!r.needs_refresh) return;
        pendingRefresh()?.then(read => { if (live && read) setShown({ key, ...read }); });
      })
      // Settled on failure too: a course whose checklist cannot be read has
      // no categories to wait for, and the layer fallback is then the answer.
      // A failed reload keeps what is on screen.
      .catch(err => {
        if (!live) return;
        console.error("study checklist load failed", err);
        setShown(prev => (prev.key === key ? prev : { ...NO_OUTLINE, key }));
      });
    return () => { live = false; };
  }, [key, userId, cid, semester, semesterReady, reads]);

  const reload = React.useCallback((courseId: string) => {
    refreshes.current.delete(`${userId}|${courseId}|${semester}`);
    setReads(n => n + 1);
  }, [userId, semester]);

  // `key` is "" when the hook is gated off (no user, course or term); nothing
  // has been read for that, so it is not ready either. An outline read for
  // another key is not shown: the course in hand has none yet.
  const ready = key !== "" && shown.key === key;
  return { outline: ready ? shown.topics : NO_OUTLINE.topics, links: ready ? shown.links : NO_OUTLINE.links, ready, reload };
}

/**
 * W8.3: learner-next for Hub Focus / Quick Reviews. `null` while still
 * loading or when the read failed — the hub keeps its graph-tier ranking.
 */
export function useStudyNext(userId: string, courseId: string): StudyNext | null {
  const [next, setNext] = React.useState<StudyNext | null>(null);

  React.useEffect(() => {
    if (!userId || !courseId) {
      setNext(null);
      return;
    }
    let live = true;
    // Drop the previous course's buckets until this read settles.
    setNext(null);
    getStudyNext(userId, courseId)
      .then(r => { if (live) setNext(r); })
      .catch(err => {
        if (!live) return;
        console.error("study next load failed", err);
        setNext(null);
      });
    return () => { live = false; };
  }, [userId, courseId]);

  return next;
}
