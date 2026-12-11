"use client";
/**
 * A knowledge graph whose concepts have cards (ConceptCard), for the
 * dashboard's graph outside the desktop stage: the top-nav layout's and the
 * phone's graph card, and the fullscreen graph. Hover peeks a node's card (a
 * phone has no hover: a tap opens it), a click opens it, and `?node=` opens
 * one, exactly as on the stage (DashboardStage), whose search and bar this
 * graph does without.
 */
import React from "react";
import { KnowledgeGraph } from "../graph/KnowledgeGraph";
import type { GraphEdge, GraphNode } from "@/lib/data";
import { cardMastery } from "../graph/concept/conceptModel";
import { useConceptHistory } from "../graph/concept/useConceptActions";
import { useCardFacts } from "./useCardFacts";
import { ConceptCard } from "./ConceptCard";
import { useStageConcepts } from "./useStageConcepts";

type GraphProps = Omit<
  React.ComponentProps<typeof KnowledgeGraph>,
  "nodes" | "edges" | "onNodeClick" | "onNodeHover" | "tooltip" | "highlightId"
>;

/** What a host hands a graph for its cards. */
export type ConceptsProps = {
  userId: string | null | undefined;
  reload: () => Promise<unknown> | void;
  /** `?node=`: the concept whose card opens once the graph has it. */
  focusNodeId: string | null;
};

export function ConceptGraph({
  scope, nodes, edges, highlightId, userId, reload, focusNodeId, ...graph
}: GraphProps & ConceptsProps & {
  /** A testid naming this graph, so a card finds its node in it. */
  scope: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  highlightId?: string;
}) {
  const concepts = useStageConcepts({ nodes, edges, focusNodeId });
  const history = useConceptHistory(userId);
  // Status, Needed first and Unlocks on the card, as Graph Mode reads them
  // (graph_mode on only: off, the card is as it was).
  const factsFor = useCardFacts(nodes, edges);
  return (
    <div data-testid={scope} className="contents">
      <KnowledgeGraph
        {...graph}
        nodes={nodes}
        edges={edges}
        highlightId={concepts.selected?.id ?? highlightId}
        onNodeClick={concepts.setSelected}
        onNodeHover={concepts.hover}
        tooltip={false}
      />
      {concepts.card && (
        <ConceptCard
          key={concepts.card.node.id}
          scope={scope}
          node={concepts.card.node}
          state={concepts.card.state}
          mastery={cardMastery(concepts.card.node, nodes)}
          facts={factsFor(concepts.card.node.id)}
          userId={userId}
          reload={reload}
          onClose={() => concepts.setSelected(null)}
          history={history}
        />
      )}
    </div>
  );
}
