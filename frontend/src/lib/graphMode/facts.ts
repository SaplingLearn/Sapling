/**
 * What a concept card says about a concept beyond its mastery: its status
 * (the Study page's, plus Fading, Growing and Ready) and how many concepts it
 * needs first and unlocks. The home graph's card and Graph Mode's read the
 * same facts, so a concept reads the same on both.
 */
import type { GraphEdge, GraphNode } from "@/lib/data";
import { buildModel, type GraphModel } from "./model";
import { stageOf, type Stage } from "./status";

export type ConceptFacts = {
  stage: Stage;
  /** Direct prerequisites ("Needed first"). */
  needs: number;
  /** Concepts that build on it directly ("Unlocks"). */
  unlocks: number;
};

/** A concept's facts, or null for a course root or an unknown id. `stage`
 *  overrides the concept's own (Graph Mode's exam lens marks more as Fading). */
export function conceptFacts(model: GraphModel, id: string, stage?: Stage): ConceptFacts | null {
  const c = model.concepts.get(id);
  if (!c) return null;
  return { stage: stage ?? stageOf(c), needs: c.pre.length, unlocks: c.post.length };
}

/** Facts for any concept of a graph, the model built once per graph. */
export function factsReader(nodes: GraphNode[], edges: GraphEdge[]): (id: string) => ConceptFacts | null {
  const model = buildModel(nodes, edges);
  return (id) => conceptFacts(model, id);
}
