"use client";
/**
 * The Study hub's reads, one hook per lifetime. All but the course outline go
 * through the read cache (lib/readCache.ts): keyed by user, term and course,
 * so a switch never shows another one's answer, and a revisit paints the last
 * one at once.
 *
 *   concepts/edges ..... getGraph(userId, semester)          useConceptGraph
 *   flashcards ......... getFlashcards(userId, -, semester)  useConceptGraph
 *   exams/deadlines .... getAllAssignments                   useStudyRecords
 *   quiz history ....... listAttempts + fetchQuizV2History   useStudyRecords
 *   study guides ....... listGuides                          useStudyRecords
 *   daily minutes/goal . getStudyDaily / setStudyDailyGoal   useStudyRecords
 *   learner-next ....... getStudyNext (W8.3)                 useStudyNext
 *   exam forecast ...... getStudyReadiness (A159)            useExamReadiness
 *   unfinished quiz .... fetchQuizV2Resume                   useQuizResume
 *   (Clov chats and plans: ./setup/clovActivity.ts useClovActivity)
 *   course outline ..... getTopicChecklist (+ refresh)       useCourseOutline
 */
import React from "react";
import type { Assignment } from "@/lib/api";
import { humanizeError } from "@/lib/errorMessage";
import type { AttemptSummary } from "@/lib/quiz/types";
import type { QuizV2HistoryRow, QuizV2Resumable } from "@/lib/quizV2/types";
import { setCached, useRead } from "@/lib/readCache";
import { reads, STUDY_ATTEMPTS } from "@/lib/screenReads";
import { setStudyDailyGoal, type StudyDaily, type StudyNext, type StudyReadiness } from "@/lib/studyApi";
import type { GuideCard } from "@/lib/studyGuide/types";
import { getTopicChecklist, refreshTopicChecklist, type AssessmentConcepts, type ChecklistTopic, type TopicChecklist } from "@/lib/topicChecklistApi";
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
  const u = userId && semesterReady ? userId : null;
  const graphRead = useRead(u ? reads.graph(u, semester) : null);
  const cardsRead = useRead(u ? reads.flashcards(u, semester) : null);
  const failed = graphRead.data === undefined && !!graphRead.error;

  React.useEffect(() => {
    if (!failed) return;
    console.error("study graph load failed", graphRead.error);
    toast.error(humanizeError(graphRead.error, "Couldn't load your concepts."));
  }, [failed, graphRead.error, toast]);

  const graph = React.useMemo<StudyGraph | null>(() => {
    if (graphRead.data) return { nodes: graphRead.data.nodes || [], edges: graphRead.data.edges || [] };
    return failed ? { nodes: [], edges: [] } : null;
  }, [graphRead.data, failed]);
  const cards = React.useMemo<FlashcardRow[]>(() => cardsRead.data?.flashcards ?? [], [cardsRead.data]);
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

/** The student's dated work (exams, quizzes, homework) across terms, and a
 *  re-read for after the dates editor writes. Used by the hub and by the
 *  Study list pages' sidebar (./shell). */
export function useStudyDates(userId: string): Pick<StudyRecords, "assignments" | "reloadAssignments"> {
  const read = useRead(userId ? reads.allAssignments(userId) : null);
  const assignments = React.useMemo(() => read.data?.assignments ?? [], [read.data]);
  return { assignments, reloadAssignments: read.reload };
}

/** The daily minutes and goal, and the save for a new goal. */
export function useDailyGoal(userId: string): Pick<StudyRecords, "daily" | "saveGoal"> {
  const toast = useToast();
  const dailySpec = userId ? reads.studyDaily(userId) : null;
  const dailyRead = useRead(dailySpec);
  const dailyKey = dailySpec?.key ?? null;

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
      if (dailyKey) {
        setCached<StudyDaily>(dailyKey, d => ({ ...(d ?? { today: "", days: [] }), goal_minutes: r.goal_minutes }));
      }
      return true;
    } catch (err) {
      console.error("daily goal save failed", err);
      toast.error(humanizeError(err, "Couldn't save your daily goal."));
      return false;
    }
  }, [userId, dailyKey, toast]);

  return { daily: dailyRead.data ?? null, saveGoal };
}

/** What the student has on record across terms: dated work, quizzes (both
 *  kinds), study guides and daily minutes. None of it is semester-scoped.
 *  Each read fails on its own: one that does leaves its list empty and the
 *  others as they are. */
export function useStudyRecords(userId: string): StudyRecords {
  const u = userId || null;
  const dates = useStudyDates(userId);
  const goal = useDailyGoal(userId);
  const attemptsRead = useRead(u ? reads.quizAttempts(u, STUDY_ATTEMPTS) : null);
  const quizSessionsRead = useRead(u ? reads.quizV2History(u) : null);
  const guidesRead = useRead(u ? reads.guides(u) : null);
  const attempts = React.useMemo(() => attemptsRead.data?.attempts ?? [], [attemptsRead.data]);
  const quizSessions = React.useMemo<QuizV2HistoryRow[]>(
    () => quizSessionsRead.data?.sessions ?? [],
    [quizSessionsRead.data],
  );
  const guides = React.useMemo(() => guidesRead.data?.guides ?? [], [guidesRead.data]);
  return { ...dates, attempts, quizSessions, guides, ...goal };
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
 * W8.3: learner-next for "Do this next" and the cards waiting to review. `null` while still
 * loading or when the read failed — the hub keeps its graph-tier ranking.
 */
export function useStudyNext(userId: string, courseId: string): StudyNext | null {
  return useRead(userId && courseId ? reads.studyNext(userId, courseId) : null).data ?? null;
}

/**
 * An exam's readiness today and on its day (`GET /api/study/{u}/readiness`,
 * spec §13 A159): the hero's exam-day forecast. Read only for an exam still
 * ahead; null while it loads, when it fails, or with no exam selected (the
 * hero then leaves the forecast out rather than guessing it).
 */
export function useExamReadiness(userId: string, courseId: string, examId: string | null): StudyReadiness | null {
  const spec = userId && courseId && examId ? reads.studyReadiness(userId, courseId, examId) : null;
  return useRead(spec).data ?? null;
}

/**
 * The course's unfinished quiz v2 session (`GET /api/quiz/v2/resume`), for
 * the Pick up row. Not read while Quiz is hidden (`enabled` false). null while
 * it loads or fails: the row then simply has no quiz card.
 */
export function useQuizResume(userId: string, courseId: string, enabled: boolean): QuizV2Resumable | null {
  const spec = enabled && userId && courseId ? reads.quizV2Resume(userId, courseId) : null;
  return useRead(spec).data ?? null;
}
