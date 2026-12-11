"use client";

/**
 * The quiz home's concept map: the course's concepts as the dashboard's
 * graph, in its box, coloured as the dashboard colours it, with the ones in
 * play outlined.
 *
 * "In play" is whatever the page is pointing at: the concepts the quiz on
 * the Start card would cover, or, while the student points at a History
 * row, the concepts that past quiz covered. The caption names whose they
 * are ("This quiz", "Nov 24 quiz").
 *
 * The graph runs to the box's edges and is framed to fit it (every concept
 * and caption inside). Its colours follow the dashboard's switch (courses
 * or mastery), and a plain wheel scrolls the page rather than zooming.
 *
 * A course over the cap (lib/conceptCap.ts) draws CONCEPTS_SHOWN of them:
 * every lit one, then the least ready, and says so under the graph with a
 * Show all (components/concepts/ConceptCapNote.tsx).
 */

import React from "react";

import { KnowledgeGraph } from "@/components/graph/KnowledgeGraph";
import { ConceptCapNote } from "@/components/concepts/ConceptCapNote";
import { cn } from "@/lib/cn";
import { leastReadyFirst, useConceptCap } from "@/lib/conceptCap";
import { levelFor } from "@/lib/levels";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { HomeCard, NOTE } from "./homeKit";
import type { ConceptGraphData } from "./useLauncherData";

export type MapTone = "start" | "history";

const KEY = { start: "bg-brand-forest", history: "bg-tool-quiz" } as const;

export interface ConceptMapProps {
  tiles: QuizV2ConceptTile[];
  graph: ConceptGraphData;
  lit: ReadonlySet<string>;
  tone: MapTone;
  /** Whose concepts are lit: "This quiz", "Nov 24 quiz". */
  caption: string;
  className?: string;
}

/** The graph's nodes and links among the home's concepts, without the
 *  course root (the home covers one course; the root says nothing). */
export function mapGraph(tiles: readonly QuizV2ConceptTile[], graph: ConceptGraphData): ConceptGraphData {
  const ids = new Set(tiles.map((t) => t.concept_id));
  const nodes = graph.nodes.filter((n) => ids.has(n.id) && !n.is_subject_root);
  const drawn = new Set(nodes.map((n) => n.id));
  const edges = graph.edges.filter((e) => drawn.has(e.source as string) && drawn.has(e.target as string));
  return { nodes, edges };
}

/** The tiles the map may draw, least ready first (a tile's shown mastery is
 *  the ladder's 0..1), each group in the home's own order. */
export function rankedTiles(tiles: readonly QuizV2ConceptTile[]): QuizV2ConceptTile[] {
  return leastReadyFirst(tiles, (t) => levelFor(t.mastery) === "profic");
}

/** `graph` kept to the shown tiles: their nodes, and only links between two of them. */
function shownGraph(drawn: ConceptGraphData, shown: readonly QuizV2ConceptTile[]): ConceptGraphData {
  const ids = new Set(shown.map((t) => t.concept_id));
  if (ids.size === drawn.nodes.length) return drawn;
  const nodes = drawn.nodes.filter((n) => ids.has(n.id));
  const edges = drawn.edges.filter((e) => ids.has(e.source as string) && ids.has(e.target as string));
  return { nodes, edges };
}

/** The box's measured size; the graph draws to it. */
function useSize(): [React.RefObject<HTMLDivElement | null>, { width: number; height: number }] {
  const ref = React.useRef<HTMLDivElement>(null);
  const [size, setSize] = React.useState({ width: 0, height: 0 });
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize({ width: Math.floor(width), height: Math.floor(height) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size];
}

export function ConceptMap({ tiles, graph, lit, tone, caption, className }: ConceptMapProps) {
  const ranked = React.useMemo(() => rankedTiles(tiles), [tiles]);
  const keep = React.useMemo(() => tiles.filter((t) => lit.has(t.concept_id)).map((t) => t.concept_id), [tiles, lit]);
  const cap = useConceptCap(ranked, (t) => t.concept_id, { keep });
  const full = React.useMemo(() => mapGraph(tiles, graph), [tiles, graph]);
  const drawn = React.useMemo(() => shownGraph(full, cap.shown), [full, cap.shown]);
  const practiced = React.useMemo(() => drawn.nodes.filter((n) => lit.has(n.id)).map((n) => n.id), [drawn, lit]);
  const litIds = tiles.filter((t) => lit.has(t.concept_id)).map((t) => t.concept_id);
  const [ref, size] = useSize();

  return (
    <HomeCard
      title="Concepts"
      bodyClassName="overflow-hidden p-0"
      aside={
        tiles.length > 0 && (
          <span
            className="flex min-w-0 items-center gap-1.5 text-sm text-text-muted"
            data-testid="quiz-v2-concept-map-caption"
          >
            <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full transition-colors", KEY[tone])} />
            <span className="truncate">{caption}</span>
          </span>
        )
      }
      className={className}
      testid="quiz-v2-concept-map"
    >
      {tiles.length === 0 ? (
        <p className={NOTE}>Your concepts will show here.</p>
      ) : (
        // `data-lit` names the lit concepts: the graph is a canvas, so this
        // is how a test (or a person in devtools) reads what the map shows.
        <div
          ref={ref}
          className="relative min-h-0 flex-1"
          data-testid="quiz-v2-concept-graph"
          data-lit={litIds.join(" ")}
        >
          {size.width > 0 && size.height > 0 && drawn.nodes.length > 0 && (
            <div className="absolute inset-0">
              <KnowledgeGraph
                nodes={drawn.nodes}
                edges={drawn.edges}
                width={size.width}
                height={size.height}
                practicedIds={practiced}
                fit
                wheelZoom="pinch"
              />
            </div>
          )}
        </div>
      )}
      {tiles.length > 0 && <ConceptCapNote {...cap.note} className="px-4 pb-3 pt-2" testId="quiz-v2-concept-cap" />}
    </HomeCard>
  );
}
