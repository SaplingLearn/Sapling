"use client";

/**
 * Everything Graph Mode reads, in one load: the graph and the student's
 * courses (as the dashboard reads them), plus every calendar item for the
 * By exam day lens (`/all`, not `/upcoming`: that one stops at the next 20
 * items, which can hide a final behind a term of homework; `examsFrom` drops
 * past dates). Both stay callable when Calendar is hidden (NAV_FEATURE_API
 * exempts them). A calendar failure only empties that lens.
 */
import React from "react";
import { getAllAssignments, getCourses, getGraph, type Assignment, type EnrolledCourse } from "@/lib/api";
import { apiToGraphNode, type GraphEdge, type GraphNode } from "@/lib/data";
import { lastGraph } from "@/lib/graph/lastGraph";
import type { GraphEdge as ApiEdge, GraphNode as ApiNode } from "@/lib/types";

/** The dashboard's edge adapter, kept here so Graph Mode leaves that screen untouched. */
function apiToGraphEdge(e: ApiEdge): GraphEdge {
  return { source: e.source as string, target: e.target as string, strength: e.strength, relationship_type: e.relationship_type };
}

export type GraphModeData = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  courses: EnrolledCourse[];
  assignments: Assignment[];
};

/** `preview` is the dashboard's last graph, drawn while the real load runs
 *  (see `lib/graph/lastGraph.ts`). It has no calendar, so the lenses and the
 *  status tiles wait for `ready`. */
type Load =
  | { status: "loading"; preview: GraphModeData | null }
  | { status: "error" }
  | { status: "ready"; data: GraphModeData };

/** `ready` = the stored semester has been read; until then nothing loads, so
 *  the map is fetched once, for the right term (as the dashboard waits). */
export function useGraphModeData(
  userId: string | null | undefined,
  semester: string,
  ready: boolean,
): Load & { retry: () => void; refresh: () => void } {
  const [load, setLoad] = React.useState<Load>({ status: "loading", preview: null });
  const [attempt, setAttempt] = React.useState(0);
  // A refresh (a concept added or deleted from a card) keeps the map on
  // screen while it re-reads; a retry shows the loading state again.
  const silent = React.useRef(false);
  React.useEffect(() => {
    if (!userId || !ready) return;
    let live = true;
    const quiet = silent.current;
    silent.current = false;
    if (!quiet) {
      const seen = lastGraph(semester);
      setLoad({
        status: "loading",
        preview: seen ? { ...seen, courses: [], assignments: [] } : null,
      });
    }
    Promise.all([
      getGraph(userId, semester || undefined),
      getCourses(userId),
      getAllAssignments(userId).catch(() => ({ assignments: [] as Assignment[] })),
    ])
      .then(([graph, courseRes, assignRes]) => {
        if (!live) return;
        const courses = courseRes.courses || [];
        setLoad({
          status: "ready",
          data: {
            courses,
            nodes: ((graph.nodes || []) as ApiNode[]).map((n) => apiToGraphNode(n, courses)),
            edges: ((graph.edges || []) as ApiEdge[]).map(apiToGraphEdge),
            assignments: (assignRes.assignments || []).filter((a) => !!a.due_date),
          },
        });
      })
      .catch(() => live && !quiet && setLoad({ status: "error" }));
    return () => {
      live = false;
    };
  }, [userId, semester, ready, attempt]);
  const retry = React.useCallback(() => setAttempt((a) => a + 1), []);
  const refresh = React.useCallback(() => {
    silent.current = true;
    setAttempt((a) => a + 1);
  }, []);
  return { ...load, retry, refresh };
}
