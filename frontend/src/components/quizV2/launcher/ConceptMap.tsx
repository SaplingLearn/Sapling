"use client";

/**
 * The quiz home's concept map: the course's concepts as a small still graph,
 * with the ones in play lit.
 *
 * "In play" is whatever the page is pointing at: the concepts the quiz on
 * the Start card would cover (green, the app's one action colour), or, while
 * the student points at a History row, the concepts that past quiz covered
 * (plum, the quiz tool's colour). Unlit concepts stay as grey outlines.
 *
 * The caption is the map's key: a dot in the lit colour and whose concepts
 * those are ("This quiz", "Nov 24 quiz"). It does not repeat the Start
 * card's choice or its concept count.
 *
 * It only shows. A course with many concepts captions only the lit ones;
 * every node still names itself on hover.
 */

import React from "react";

import { cn } from "@/lib/cn";
import { truncateLabel } from "@/lib/graph/nodeStyle";
import type { GraphEdge } from "@/lib/types";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { LABEL_ALL_UP_TO, MAP_HEIGHT, MAP_WIDTH, layoutConcepts } from "./conceptMap";
import { HomeCard, NOTE } from "./homeKit";

export type MapTone = "start" | "history";

const TONE = {
  start: { dot: "fill-brand-forest", halo: "fill-sap-100", line: "stroke-brand-forest", key: "bg-brand-forest" },
  history: { dot: "fill-tool-quiz", halo: "fill-tool-quiz-soft", line: "stroke-tool-quiz", key: "bg-tool-quiz" },
} as const;

export interface ConceptMapProps {
  tiles: QuizV2ConceptTile[];
  edges: GraphEdge[];
  lit: ReadonlySet<string>;
  tone: MapTone;
  /** Whose concepts are lit: "This quiz", "Nov 24 quiz". */
  caption: string;
  className?: string;
}

export function ConceptMap({ tiles, edges, lit, tone, caption, className }: ConceptMapProps) {
  // Laid out once per course; the selection only changes colours.
  const layout = React.useMemo(() => layoutConcepts(tiles, edges), [tiles, edges]);
  const at = React.useMemo(() => new Map(layout.points.map((p) => [p.id, p])), [layout]);
  const litCount = tiles.filter((t) => lit.has(t.concept_id)).length;
  const captionAll = tiles.length <= LABEL_ALL_UP_TO;
  const colors = TONE[tone];

  return (
    <HomeCard
      title="Concepts"
      aside={
        tiles.length > 0 && (
          <span
            className="flex min-w-0 items-center gap-1.5 text-sm text-text-muted"
            data-testid="quiz-v2-concept-map-caption"
          >
            <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full transition-colors", colors.key)} />
            <span className="truncate">{caption}</span>
          </span>
        )
      }
      className={cn("min-h-80", className)}
      testid="quiz-v2-concept-map"
    >
      {tiles.length === 0 ? (
        <p className={NOTE}>Your concepts will show here.</p>
      ) : (
        // The drawing runs to the card's edges (it keeps its own margin, in
        // `conceptMap.ts`); only the title row sits at the card's inset. It
        // fills the room the tile has and asks for none of its own, so in the
        // bento the cards beside the map set the rows and the map follows.
        <div className="relative -mx-5 -mb-5 min-h-0 flex-1">
          <svg
            viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
            className="absolute inset-0 size-full"
            role="img"
            aria-label={`${litCount} of ${tiles.length} concepts lit`}
          >
            {layout.links.map((link) => {
              const a = at.get(link.source);
              const b = at.get(link.target);
              if (!a || !b) return null;
              const on = lit.has(link.source) && lit.has(link.target);
              return (
                <line
                  key={`${link.source}|${link.target}`}
                  x1={a.x}
                  y1={a.y}
                  x2={b.x}
                  y2={b.y}
                  strokeWidth={on ? 1.6 : 1}
                  className={cn("transition-colors", on ? cn(colors.line, "opacity-55") : "stroke-ink-300 opacity-50")}
                />
              );
            })}
            {tiles.map((tile) => {
              const p = at.get(tile.concept_id);
              if (!p) return null;
              const on = lit.has(tile.concept_id);
              const name = tile.name.trim() || "Concept";
              return (
                <g key={tile.concept_id} data-testid={`quiz-v2-map-node-${tile.concept_id}`} data-lit={on || undefined}>
                  <title>{`${name} · ${Math.round(tile.mastery * 100)}%`}</title>
                  {on ? (
                    <>
                      <circle cx={p.x} cy={p.y} r={12} className={cn("transition-colors", colors.halo)} />
                      <circle cx={p.x} cy={p.y} r={6.5} className={cn("transition-colors", colors.dot)} />
                    </>
                  ) : (
                    <circle cx={p.x} cy={p.y} r={5} strokeWidth={1.5} className="fill-bg-panel stroke-ink-300" />
                  )}
                  {(on || captionAll) && (
                    <text
                      x={p.x}
                      y={p.y + (on ? 22 : 19)}
                      textAnchor="middle"
                      className={cn("text-xs", on ? "fill-text font-semibold" : "fill-text-muted")}
                    >
                      {truncateLabel(name, 24)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </HomeCard>
  );
}
