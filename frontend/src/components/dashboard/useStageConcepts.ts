"use client";

import React from "react";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { filterGraph } from "../graph/concept/conceptModel";
import type { ConceptCardState } from "./ConceptCard";
import { capStageGraph } from "./stageCap";

/** How long the pointer rests on a node before its card peeks: sweeping
 *  across the graph never flashes cards. */
export const PEEK_DELAY_MS = 120;

/**
 * A graph's concepts: which card is open, which one the pointer peeks,
 * the search (the graph keeps only its matches while it is typed) and the
 * graph that leaves. Cards are held by id and read off `nodes`, so a reload
 * (an add, a delete, a quiz) shows the fresh mastery, and a node that is gone
 * closes its card.
 *
 * A course over the cap draws CONCEPTS_SHOWN concepts (`./stageCap`): the
 * open one and its neighbours always; "Show all" draws every one. A search
 * reads the whole graph, so it still finds a concept the cap hid.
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
  const [selectedId, setSelectedId] = React.useState<string | null>(null);
  const setSelected = React.useCallback((n: GraphNode | null) => setSelectedId(n?.id ?? null), []);
  const [query, setQuery] = React.useState("");
  const focusApplied = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!focusNodeId || focusApplied.current === focusNodeId) return;
    if (!nodes.some((n) => n.id === focusNodeId)) return;
    focusApplied.current = focusNodeId;
    setSelectedId(focusNodeId);
  }, [focusNodeId, nodes]);
  const byId = React.useCallback((id: string | null) => (id && nodes.find((n) => n.id === id)) || null, [nodes]);
  const selected = byId(selectedId);
  const [expanded, setExpanded] = React.useState(false);
  const toggleAll = React.useCallback(() => setExpanded((e) => !e), []);
  const capped = React.useMemo(
    () => capStageGraph(nodes, edges, { expanded, keepId: selected?.id ?? null }),
    [nodes, edges, expanded, selected?.id],
  );
  const graph = React.useMemo(
    () => (query.trim() ? filterGraph(nodes, edges, query) : { nodes: capped.nodes, edges: capped.edges }),
    [nodes, edges, query, capped],
  );
  // What the cap note says (components/concepts/ConceptCapNote).
  const cap = { total: capped.total, shown: capped.shown, expanded, capable: capped.capable, onToggle: toggleAll };

  // Hover peeks after a short rest on a node; leaving clears it at once.
  const [peekId, setPeekId] = React.useState<string | null>(null);
  const peekTimer = React.useRef<number | undefined>(undefined);
  React.useEffect(() => () => window.clearTimeout(peekTimer.current), []);
  const hover = React.useCallback((n: GraphNode | null) => {
    window.clearTimeout(peekTimer.current);
    if (!n) setPeekId(null);
    else peekTimer.current = window.setTimeout(() => setPeekId(n.id), PEEK_DELAY_MS);
  }, []);
  const peek = byId(peekId);
  // The card on screen: the open concept's, else the peeked one's.
  const card: { node: GraphNode; state: ConceptCardState } | null = selected
    ? { node: selected, state: "open" }
    : peek ? { node: peek, state: "peek" } : null;

  return { selected, setSelected, query, setQuery, graph, hover, card, cap };
}
