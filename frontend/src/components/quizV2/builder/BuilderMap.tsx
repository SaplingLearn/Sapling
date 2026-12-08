"use client";

/**
 * The Map view (`Quiz Launcher 7.dc.html`, frame 7.8).
 *
 * The prototype draws the knowledge graph with its own scripts; the handoff
 * says to reuse the Tree's renderer instead. That renderer wants graph
 * nodes, positions and prerequisite edges, and `GET /quiz/v2/setup` serves
 * none of the three: it serves concepts with a unit. So this is the map's
 * groups, one cluster per unit, drawn with the graph's own concept marks, and
 * it has no links between concepts. Pressing a mark opens its detail, as in
 * the prototype; a selected one carries the tick the prototype draws.
 */

import React from "react";

import { Button } from "@/components/ui/Button";
import { Tooltip } from "@/components/ui/Tooltip";
import { cn } from "@/lib/cn";

import { Mark } from "./BuilderCard";
import { mapLayout } from "./builderModel";
import type { Shelf } from "./builderModel";

const ZOOMS = [0.6, 0.8, 1, 1.25, 1.5];
const MAP_H = 560;

/** A zoom key: the small ghost button, squared around its sign. */
const ZOOM_BTN = "size-7 justify-center p-0";

export function BuilderMap({
  racks,
  selected,
  onOpen,
  title,
  panelOpen,
}: {
  racks: Shelf[];
  selected: string[];
  onOpen: (id: string, opener: HTMLElement) => void;
  /** The course, for the map's accessible name. */
  title: string;
  /** The detail panel covers the right edge; the zoom keys step aside. */
  panelOpen?: boolean;
}) {
  const [zoom, setZoom] = React.useState(2);
  const layout = React.useMemo(() => mapLayout(racks), [racks]);
  const k = ZOOMS[zoom];

  return (
    <div
      className="relative overflow-hidden rounded-lg border border-border bg-bg"
      data-testid="quiz-v2-builder-map-view"
    >
      <div
        className="overflow-auto"
        // Runtime: the map is a fixed-height window onto a laid-out canvas.
        style={{ height: MAP_H }}
        role="group"
        aria-label={`${title} concepts by unit`}
      >
        <div
          className="relative origin-top-left"
          // Runtime: the canvas size comes from the layout and the zoom.
          style={{
            width: layout.width,
            height: layout.height,
            transform: `scale(${k})`,
            marginRight: layout.width * (k - 1),
            marginBottom: layout.height * (k - 1),
          }}
        >
          {layout.units.map((unit) => (
            <div key={unit.name}>
              <h3
                className="h-serif absolute m-0 text-lg text-text"
                style={{ left: unit.x + 18, top: unit.y + 6 }}
              >
                {unit.name}
              </h3>
              {unit.marks.map(({ tile, x, y }) => {
                const on = selected.includes(tile.concept_id);
                return (
                  <button
                    key={tile.concept_id}
                    type="button"
                    aria-haspopup="dialog"
                    aria-label={on ? `${tile.name}, selected` : tile.name}
                    onClick={(e) => onOpen(tile.concept_id, e.currentTarget)}
                    className="absolute flex w-20 -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-1 rounded-md py-1 hover:bg-bg-subtle focus-visible:ring-2 focus-visible:ring-accent"
                    style={{ left: x, top: y }}
                    data-testid={`quiz-v2-builder-map-node-${tile.concept_id}`}
                  >
                    <span className="relative">
                      <Mark tile={tile} size={40} />
                      {on && (
                        <span
                          aria-hidden="true"
                          className="absolute -right-1 -top-1 grid size-4.5 place-items-center rounded-full bg-brand-forest text-2xs text-text-on-fill ring-2 ring-bg"
                          data-testid={`quiz-v2-builder-map-check-${tile.concept_id}`}
                        >
                          ✓
                        </span>
                      )}
                    </span>
                    <span className="line-clamp-2 text-center text-xs leading-tight text-text-dim">
                      {tile.name}
                    </span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>
      <div
        className={cn(
          "absolute bottom-3.5 flex flex-col gap-0.5 rounded-md border border-border bg-bg-panel p-1 shadow-sm",
          panelOpen ? "right-108.5" : "right-3.5",
        )}
      >
        <Tooltip content="Zoom in">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Zoom in"
            disabled={zoom === ZOOMS.length - 1}
            onClick={() => setZoom((z) => Math.min(z + 1, ZOOMS.length - 1))}
            className={ZOOM_BTN}
            data-testid="quiz-v2-builder-zoom-in"
          >
            +
          </Button>
        </Tooltip>
        <Tooltip content="Zoom out">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Zoom out"
            disabled={zoom === 0}
            onClick={() => setZoom((z) => Math.max(z - 1, 0))}
            className={ZOOM_BTN}
            data-testid="quiz-v2-builder-zoom-out"
          >
            −
          </Button>
        </Tooltip>
        <Tooltip content="Fit">
          <Button
            variant="ghost"
            size="sm"
            aria-label="Reset zoom"
            onClick={() => setZoom(2)}
            className={ZOOM_BTN}
            data-testid="quiz-v2-builder-zoom-fit"
          >
            ⟲
          </Button>
        </Tooltip>
      </div>
    </div>
  );
}
