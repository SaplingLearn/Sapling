"use client";

/**
 * Everything Graph Mode reads, in one load: the graph and the student's
 * courses (as the dashboard reads them), plus upcoming calendar items for
 * the By exam day lens. A calendar failure only empties that lens.
 */
import React from "react";
import { getCourses, getGraph, getUpcomingAssignments, type Assignment, type EnrolledCourse } from "@/lib/api";
import { apiToGraphNode, type GraphEdge, type GraphNode } from "@/lib/data";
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

type Load = { status: "loading" } | { status: "error" } | { status: "ready"; data: GraphModeData };

export function useGraphModeData(userId: string | null | undefined, semester?: string): Load & { retry: () => void } {
  const [load, setLoad] = React.useState<Load>({ status: "loading" });
  const [attempt, setAttempt] = React.useState(0);
  React.useEffect(() => {
    if (!userId) return;
    let live = true;
    setLoad({ status: "loading" });
    Promise.all([
      getGraph(userId, semester || undefined),
      getCourses(userId),
      getUpcomingAssignments(userId).catch(() => ({ assignments: [] as Assignment[] })),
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
      .catch(() => live && setLoad({ status: "error" }));
    return () => {
      live = false;
    };
  }, [userId, semester, attempt]);
  const retry = React.useCallback(() => setAttempt((a) => a + 1), []);
  return { ...load, retry };
}
