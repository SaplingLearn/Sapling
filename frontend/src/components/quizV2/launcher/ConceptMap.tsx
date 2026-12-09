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
 * It only shows. A course with many concepts captions only the lit ones;
 * every node still names itself on hover.
 */

import React from "react";

import { cn } from "@/lib/cn";
import { truncateLabel } from "@/lib/graph/nodeStyle";
import type { GraphEdge } from "@/lib/types";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { LABEL_ALL_UP_TO, MAP_HEIGHT, MAP_WIDTH, layoutConcepts } from "./conceptMap";

export type MapTone = "start" | "history";

const TONE = {
  start: { dot: "fill-brand-forest", halo: "fill-sap-100", line: "stroke-brand-forest" },
  history: { dot: "fill-tool-quiz", halo: "fill-tool-quiz-soft", line: "stroke-tool-quiz" },
} as const;

export interface ConceptMapProps {
  tiles: QuizV2ConceptTile[];
  edges: GraphEdge[];
  lit: ReadonlySet<string>;
  tone: MapTone;
  /** What is lit, for the header: "Midterm 2", "Dec 6 quiz". */
  caption: string;
}

export function ConceptMap({ tiles, edges, lit, tone, caption }: ConceptMapProps) {
  const headingId = React.useId();
  // Laid out once per course; the selection only changes colours.
  const layout = React.useMemo(() => layoutConcepts(tiles, edges), [tiles, edges]);
  const at = React.useMemo(() => new Map(layout.points.map((p) => [p.id, p])), [layout]);
  const litCount = tiles.filter((t) => lit.has(t.concept_id)).length;
  const captionAll = tiles.length <= LABEL_ALL_UP_TO;
  const colors = TONE[tone];

  return (
    <section
      aria-labelledby={headingId}
      className="card flex min-h-80 min-w-0 flex-1 flex-col overflow-hidden p-0"
      data-testid="quiz-v2-concept-map"
    >
      <div className="flex items-baseline justify-between gap-3 px-4 pt-3">
        <h2 id={headingId} className="m-0 text-md font-semibold text-text">
          Concepts
        </h2>
        <span className="truncate text-sm text-text-muted" data-testid="quiz-v2-concept-map-caption">
          {caption} · {litCount} of {tiles.length}
        </span>
      </div>
      {tiles.length === 0 ? (
        <p className="m-0 flex flex-1 items-center justify-center p-6 text-center text-md text-text-muted">
          Your concepts show here once you add course material.
        </p>
      ) : (
        <svg
          viewBox={`0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`}
          className="block min-h-0 w-full flex-1"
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
      )}
    </section>
  );
}
