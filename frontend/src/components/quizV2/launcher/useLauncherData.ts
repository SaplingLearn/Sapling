"use client";

/**
 * Everything the quiz home reads, one hook per request.
 *
 * The home is drawn from `/config` and `/setup`; without either it cannot
 * be used, so those two share one status. The due card, the unfinished
 * quiz and the history are extras: each has its own read, and a failed one
 * leaves its part of the page quiet and the rest of it working.
 */

import React from "react";

import { getDocuments } from "@/lib/api";
import {
  fetchQuizV2Config,
  fetchQuizV2History,
  fetchQuizV2Resume,
  fetchQuizV2Reviews,
  fetchQuizV2Setup,
} from "@/lib/quizV2/api";
import type {
  QuizV2ConceptTile,
  QuizV2Config,
  QuizV2HistoryRow,
  QuizV2Resumable,
  QuizV2ReviewPlan,
} from "@/lib/quizV2/types";
import { apiToGraphNode, type GraphNode } from "@/lib/data";
import { useRead } from "@/lib/readCache";
import { reads } from "@/lib/screenReads";
import type { GraphNode as ApiNode, Document, GraphEdge } from "@/lib/types";

/** How many finished quizzes the home asks for. */
export const HISTORY_ROWS = 20;

export interface LauncherSetup {
  status: "loading" | "ready" | "failed";
  config: QuizV2Config | null;
  /** The course's concepts, neediest first. */
  tiles: QuizV2ConceptTile[];
  reload: () => void;
}

/** The scope a read was made for: a course id, or every course. */
const scopeOf = (courseId: string | null) => courseId ?? "";

/**
 * `/config` and `/setup` for one course.
 *
 * `enabled` is false until the page knows which course it is on, so a
 * student with courses is never shown every course's concepts first and
 * their own course's a moment later.
 */
export function useLauncherSetup(
  userId: string,
  courseId: string | null,
  enabled: boolean,
): LauncherSetup {
  const [config, setConfig] = React.useState<QuizV2Config | null>(null);
  const [found, setFound] = React.useState<{ scope: string; tiles: QuizV2ConceptTile[] } | null>(null);
  const [failed, setFailed] = React.useState(false);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!userId || !enabled) return;
    let live = true;
    setFailed(false);
    void Promise.all([fetchQuizV2Config(userId), fetchQuizV2Setup(userId, { courseId })])
      .then(([cfg, setup]) => {
        if (!live) return;
        setConfig(cfg);
        setFound({ scope: scopeOf(courseId), tiles: setup.concepts ?? [] });
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [userId, courseId, enabled, attempt]);

  const reload = React.useCallback(() => setAttempt((n) => n + 1), []);
  // The tiles of the course on screen, never the one just left.
  const current = found && found.scope === scopeOf(courseId) ? found : null;
  const status = failed ? "failed" : config && current ? "ready" : "loading";
  return { status, config, tiles: current?.tiles ?? [], reload };
}

export interface Loaded<T> {
  /** False until the read has answered, either way. */
  ready: boolean;
  value: T;
}

/** One read per scope, whose failure is the empty answer. */
function useScoped<T>(
  userId: string,
  courseId: string | null,
  enabled: boolean,
  empty: T,
  read: (userId: string, courseId: string | null) => Promise<T>,
): Loaded<T> {
  const [found, setFound] = React.useState<{ scope: string; value: T } | null>(null);
  // `read` is one of the module-level functions below, the same on every
  // render, so it is safe to leave out of the list.
  React.useEffect(() => {
    if (!userId || !enabled) return;
    let live = true;
    const scope = scopeOf(courseId);
    void read(userId, courseId)
      .then((value) => {
        if (live) setFound({ scope, value });
      })
      // Help, never a promise: a failed read is the empty one.
      .catch(() => {
        if (live) setFound({ scope, value: empty });
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, courseId, enabled]);
  const current = found && found.scope === scopeOf(courseId) ? found : null;
  return { ready: current !== null, value: current ? current.value : empty };
}

const NO_REVIEWS: QuizV2ReviewPlan | null = null;
const readReviews = (userId: string, courseId: string | null): Promise<QuizV2ReviewPlan | null> =>
  fetchQuizV2Reviews(userId, { courseId });

/** §16: what is due to be tested again. */
export function useDueReviews(userId: string, courseId: string | null, enabled: boolean) {
  return useScoped(userId, courseId, enabled, NO_REVIEWS, readReviews);
}

export interface LauncherPast {
  resume: QuizV2Resumable | null;
  history: QuizV2HistoryRow[];
  /** When the answers landed: the clock the list's dates are read against. */
  readAt: Date;
}

const readPast = async (userId: string, courseId: string | null): Promise<LauncherPast> => {
  // Settled apart: a failed resume read must not hide the finished quizzes.
  const [resume, history] = await Promise.allSettled([
    fetchQuizV2Resume(userId, courseId),
    fetchQuizV2History(userId, { courseId, limit: HISTORY_ROWS }),
  ]);
  return {
    resume: resume.status === "fulfilled" ? resume.value : null,
    history: history.status === "fulfilled" ? (history.value.sessions ?? []) : [],
    readAt: new Date(),
  };
};

// One object for the life of the module, so "nothing yet" is a stable value.
const NO_PAST: LauncherPast = { resume: null, history: [], readAt: new Date(0) };

/** The quiz left unfinished, and the finished ones. */
export function usePastQuizzes(userId: string, courseId: string | null, enabled: boolean) {
  return useScoped(userId, courseId, enabled, NO_PAST, readPast);
}

export interface LibraryFiles {
  status: "idle" | "loading" | "ready" | "failed";
  documents: Document[];
}

/**
 * The student's own Library documents, read the first time they are wanted.
 *
 * Only theirs (`/documents/user/{id}`): a twin made from a classmate's
 * shared upload would put that classmate's exam in front of them, and the
 * server checks the ids again for the same reason.
 */
export function useLibraryFiles(userId: string, wanted: boolean): LibraryFiles {
  const [state, setState] = React.useState<LibraryFiles>({ status: "idle", documents: [] });
  const asked = React.useRef(false);
  React.useEffect(() => {
    if (!userId || !wanted || asked.current) return;
    asked.current = true;
    setState({ status: "loading", documents: [] });
    void getDocuments(userId)
      .then((found) => setState({ status: "ready", documents: (found.documents ?? []) as Document[] }))
      .catch(() => setState({ status: "failed", documents: [] }));
  }, [userId, wanted]);
  return state;
}

export interface ConceptGraphData {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

const NO_GRAPH: ConceptGraphData = { nodes: [], edges: [] };

/**
 * The student's graph, for the concept map: the same nodes, links and
 * course colours the dashboard draws, through the same shared reads. The
 * map keeps only the concepts on the home. A failed read draws no map.
 */
export function useConceptGraph(userId: string): ConceptGraphData {
  const graph = useRead(userId ? reads.graph(userId, "") : null);
  const courseList = useRead(userId ? reads.courses(userId) : null);
  return React.useMemo(() => {
    const courses = courseList.data?.courses ?? [];
    const nodes = ((graph.data?.nodes ?? []) as ApiNode[]).map((n) => apiToGraphNode(n, courses));
    return nodes.length === 0 ? NO_GRAPH : { nodes, edges: (graph.data?.edges ?? []) as GraphEdge[] };
  }, [graph.data, courseList.data]);
}
