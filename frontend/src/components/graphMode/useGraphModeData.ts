"use client";

/**
 * Everything Graph Mode reads, in ONE call: `GET /api/graph-mode/{id}/map`
 * (`backend/services/graph_mode/map.py`). The server returns the graph, the
 * student's courses, and every field the map draws: each concept's status,
 * what it needs and unlocks, whether it is ready, how far it leads, the
 * signals it wears and the tools that answer for it; plus the term's exams
 * with what they cover, the three lenses' lists, the bridges, the plan and
 * the thresholds behind all of it. The browser derives none of these.
 *
 * While the call is in flight the screen draws the dashboard's last graph
 * (`lib/graph/lastGraph.ts`): the shape of the map, with no status on it.
 */
import React from "react";
import type { EnrolledCourse } from "@/lib/api";
import { getGraphMap, reportEvent } from "@/lib/graphMode/api";
import { apiToGraphNode, type GraphEdge, type GraphNode } from "@/lib/data";
import { lastGraph } from "@/lib/graph/lastGraph";
import type { ConceptExtras, GraphMap } from "@/lib/graphMode/types";
import type { GraphEdge as ApiEdge, GraphNode as ApiNode } from "@/lib/types";

/** The computed fields the server adds, carried across the dashboard's node
 *  adapter (which builds a fresh object and would otherwise drop them). */
const EXTRAS: (keyof ConceptExtras)[] = [
  "stage",
  "stage_reason",
  "needs",
  "unlocks",
  "ready",
  "signals",
  "slip",
  "further",
  "further_open",
  "ago",
  "tools",
];

function withExtras(node: ApiNode, courses: EnrolledCourse[]): GraphNode {
  const drawn = apiToGraphNode(node, courses) as GraphNode & Partial<ConceptExtras>;
  for (const key of EXTRAS) {
    const value = (node as unknown as Partial<ConceptExtras>)[key];
    if (value !== undefined) (drawn as Record<string, unknown>)[key] = value;
  }
  return drawn;
}

/** The dashboard's edge adapter, kept here so Graph Mode leaves that screen untouched. */
function apiToGraphEdge(e: ApiEdge): GraphEdge {
  return { source: e.source as string, target: e.target as string, strength: e.strength, relationship_type: e.relationship_type };
}

export type GraphModeData = {
  nodes: GraphNode[];
  edges: GraphEdge[];
  courses: EnrolledCourse[];
  /** The map payload as the server sent it; null while previewing the
   *  dashboard's last graph, which carries none of these fields. */
  server: GraphMap | null;
};

/** `preview` is the dashboard's last graph, drawn while the real load runs.
 *  It carries none of the server's fields, so the lenses and the status tiles
 *  wait for `ready`. */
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
  // `graph_mode.opened` is reported once, with the first map that arrives.
  const opened = React.useRef(false);
  React.useEffect(() => {
    if (!userId || !ready) return;
    let live = true;
    const quiet = silent.current;
    silent.current = false;
    if (!quiet) {
      const seen = lastGraph(semester);
      setLoad({
        status: "loading",
        preview: seen ? { ...seen, courses: [], server: null } : null,
      });
    }
    getGraphMap(userId, semester || undefined)
      .then((map) => {
        if (!live) return;
        const courses = (map.courses || []) as EnrolledCourse[];
        if (!opened.current) {
          opened.current = true;
          const roots = (map.nodes || []).filter((n) => n.is_subject_root).length;
          reportEvent(userId, { event: "opened", concepts: (map.nodes || []).length - roots, courses: roots });
        }
        setLoad({
          status: "ready",
          data: {
            courses,
            nodes: ((map.nodes || []) as unknown as ApiNode[]).map((n) => withExtras(n, courses)),
            edges: ((map.edges || []) as unknown as ApiEdge[]).map(apiToGraphEdge),
            server: map,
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
