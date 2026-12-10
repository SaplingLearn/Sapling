"use client";
/**
 * Status, Needed first and Unlocks on a dashboard concept card, as Graph Mode
 * reads them (`lib/graphMode/facts`), only while flag `graph_mode` is on.
 * Off, every card gets `null` and draws exactly as it did before Graph Mode:
 * the server's tier word, no status tile, no Needed first / Unlocks row.
 */
import React from "react";
import { useFlag } from "@/context/FlagsContext";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { factsReader, type ConceptFacts } from "@/lib/graphMode/facts";

export function useCardFacts(nodes: GraphNode[], edges: GraphEdge[]): (id: string) => ConceptFacts | null {
  const on = useFlag("graph_mode") === "on";
  const read = React.useMemo(() => (on ? factsReader(nodes, edges) : null), [on, nodes, edges]);
  return React.useCallback((id: string) => (read ? read(id) : null), [read]);
}
