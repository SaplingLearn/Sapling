"use client";

import React from "react";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { filterGraph } from "../graph/concept/conceptModel";
import type { ConceptCardState } from "./ConceptCard";

/** How long the pointer rests on a node before its card peeks: sweeping
 *  across the graph never flashes cards. */
export const PEEK_DELAY_MS = 120;

/**
 * The stage's concepts: which card is open, which one the pointer peeks,
 * the search (the graph keeps only its matches while it is typed) and the
 * graph that leaves.
 *
 * `?node=<id>` (a quiz started from a card coming back) opens that card once
 * per link, as a click would: a reload after an add or a delete rebuilds the
 * nodes, and reopening a card the student closed would be a haunting. An
 * unknown id is ignored: a concept deleted since lands on an ordinary
 * dashboard.
 */
export function useStageConcepts({
  nodes, edges, focusNodeId,
}: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  focusNodeId: string | null;
}) {
  const [selected, setSelected] = React.useState<GraphNode | null>(null);
  const [query, setQuery] = React.useState("");
  const focusApplied = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!focusNodeId || !nodes.length || focusApplied.current === focusNodeId) return;
    const target = nodes.find((n) => n.id === focusNodeId);
    if (!target) return;
    focusApplied.current = focusNodeId;
    setSelected(target);
  }, [focusNodeId, nodes]);
  const graph = React.useMemo(() => filterGraph(nodes, edges, { query, tier: "all" }), [nodes, edges, query]);

  // Hover peeks after a short rest on a node; leaving clears it at once.
  const [peek, setPeek] = React.useState<GraphNode | null>(null);
  const peekTimer = React.useRef<number | undefined>(undefined);
  React.useEffect(() => () => window.clearTimeout(peekTimer.current), []);
  const hover = React.useCallback((n: GraphNode | null) => {
    window.clearTimeout(peekTimer.current);
    if (!n) setPeek(null);
    else peekTimer.current = window.setTimeout(() => setPeek(n), PEEK_DELAY_MS);
  }, []);
  // The card on screen: the open concept's, else the peeked one's.
  const card: { node: GraphNode; state: ConceptCardState } | null = selected
    ? { node: selected, state: "open" }
    : peek ? { node: peek, state: "peek" } : null;

  return { selected, setSelected, query, setQuery, graph, hover, card };
}
