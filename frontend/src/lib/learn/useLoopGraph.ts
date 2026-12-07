"use client";
/**
 * The knowledge map behind the loop screen: the student's graph, read once the
 * courses are in and again whenever a grade could have moved it. Owns its one
 * read (GET /api/graph) and nothing else.
 *
 * Only the latest request may write: a slow earlier read must never overwrite a
 * newer one.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { getGraph, type EnrolledCourse } from "@/lib/api";
import { apiToGraphNode, type GraphEdge, type GraphNode } from "@/lib/data";
import type { GraphEdge as ApiEdge, GraphNode as ApiNode } from "@/lib/types";

export interface LoopGraphState {
  graph: { nodes: GraphNode[]; edges: GraphEdge[] };
  loading: boolean;
  error: boolean;
  refresh: () => Promise<void>;
}

export function useLoopGraph(userId: string, courses: EnrolledCourse[] | null): LoopGraphState {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);
  const [graph, setGraph] = useState<{ nodes: GraphNode[]; edges: GraphEdge[] }>({ nodes: [], edges: [] });
  const request = useRef(0);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  const refresh = useCallback(async () => {
    if (!userId) return;
    const own = ++request.current;
    setLoading(true);
    setError(false);
    try {
      const g = await getGraph(userId);
      if (!mounted.current || own !== request.current) return;
      const nodes = ((g.nodes ?? []) as ApiNode[]).map((n) => apiToGraphNode(n, courses ?? []));
      const edges = ((g.edges ?? []) as ApiEdge[]).map((e) => ({
        source: e.source as string, target: e.target as string, strength: e.strength,
      }));
      setGraph({ nodes, edges });
    } catch {
      if (mounted.current && own === request.current) setError(true);
    } finally {
      if (mounted.current && own === request.current) setLoading(false);
    }
  }, [userId, courses]);

  useEffect(() => {
    if (courses) void refresh();
  }, [courses, refresh]);

  return { graph, loading, error, refresh };
}
