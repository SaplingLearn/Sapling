"use client";

/**
 * One unit's shelf (`Quiz Launcher 7.dc.html`, the By-unit frames): a title
 * with its count, progress and exams, then the unit's concepts.
 *
 * Four cards fit; a unit with more slides sideways under arrows, fading out
 * at the right edge, and "See all" lays every card out in a grid instead.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";

import { quizStyles as q } from "../kit";
import { BuilderCard } from "./BuilderCard";
import { UNSHELVED, idsOf } from "./builderModel";
import type { Shelf } from "./builderModel";

/** How many cards fit across before the shelf starts to slide. */
const VISIBLE = 4;

const ROUND = cn(
  "grid size-8.5 place-items-center rounded-full border border-border-strong bg-bg-panel text-text",
  "[--raise:var(--raise-neutral)]",
  q.raisedSm,
);

export function BuilderShelf({
  shelf,
  selected,
  onToggle,
  onQuizUnit,
  onDetail,
}: {
  shelf: Shelf;
  selected: string[];
  onToggle: (id: string) => void;
  onQuizUnit: (ids: string[]) => void;
  onDetail?: (id: string, opener: HTMLElement) => void;
}) {
  const [expanded, setExpanded] = React.useState(false);
  const track = React.useRef<HTMLDivElement>(null);
  const many = shelf.tiles.length > VISIBLE;
  const slides = many && !expanded;

  const slide = (dir: 1 | -1) => {
    const el = track.current;
    // A card and its gap, three at a time: the prototype's step.
    el?.scrollBy?.({ left: dir * el.clientWidth * 0.75, behavior: "smooth" });
  };

  return (
    <section
      className="flex flex-col gap-2.5"
      aria-label={shelf.name}
      data-testid={`quiz-v2-builder-shelf-${shelf.name}`}
    >
      <div className="flex min-h-9 flex-wrap items-center gap-3">
        <h2 className="whitespace-nowrap font-serif text-xl font-semibold leading-tight text-text">
          {shelf.name}: {shelf.tiles.length}
        </h2>
        {shelf.name !== UNSHELVED && (
          <>
            <span className="ml-1.5 flex w-42 items-center gap-2">
              <span className="h-1.5 flex-1 overflow-hidden rounded-xs bg-bg-soft">
                <span
                  className="block h-full rounded-xs bg-brand-forest"
                  // Runtime: the shelf's mean mastery.
                  style={{ width: `${Math.round(shelf.progress * 100)}%` }}
                />
              </span>
              <span className="text-sm tabular-nums text-text-dim">
                {Math.round(shelf.progress * 100)}%
              </span>
            </span>
            {shelf.exams.map((name) => (
              <span
                key={name}
                className="rounded-full bg-bg-soft px-2 py-0.5 text-2xs uppercase tracking-wide text-text-dim"
              >
                {name}
              </span>
            ))}
          </>
        )}
        <span className="flex-1" />
        {slides && (
          <>
            <button
              type="button"
              aria-label="Previous"
              onClick={() => slide(-1)}
              className={ROUND}
              data-testid={`quiz-v2-builder-prev-${shelf.name}`}
            >
              <Icon name="chevron-left" size={11} />
            </button>
            <button
              type="button"
              aria-label="Next"
              onClick={() => slide(1)}
              className={ROUND}
              data-testid={`quiz-v2-builder-next-${shelf.name}`}
            >
              <Icon name="chevron-right" size={11} />
            </button>
          </>
        )}
        {many && (
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((e) => !e)}
            className="px-1.5 text-md font-semibold text-brand-forest hover:text-brand-forest-hover"
            data-testid={`quiz-v2-builder-see-all-${shelf.name}`}
          >
            {expanded ? "Show less" : `See all ${shelf.tiles.length}`}
          </button>
        )}
        <button
          type="button"
          onClick={() => onQuizUnit(idsOf(shelf))}
          className={cn(
            "h-9 rounded-lg border border-border-strong bg-bg-panel px-3.5 text-md font-semibold text-brand-forest",
            "[--raise:var(--raise-neutral)]",
            q.raisedSm,
          )}
          data-testid={`quiz-v2-builder-quiz-unit-${shelf.name}`}
        >
          Quiz unit
        </button>
      </div>
      <div
        ref={track}
        className={cn(
          "-mx-0.5 -mt-1 flex gap-3 px-0.5 pb-2 pt-1",
          expanded
            ? "flex-wrap"
            : "snap-x snap-mandatory overflow-x-auto [scrollbar-width:none]",
          slides &&
            "pr-22 [mask-image:linear-gradient(to_right,black_calc(100%-5.5rem),transparent)]",
        )}
        data-testid={`quiz-v2-builder-track-${shelf.name}`}
      >
        {shelf.tiles.map((tile) => (
          <BuilderCard
            key={tile.concept_id}
            tile={tile}
            on={selected.includes(tile.concept_id)}
            onToggle={() => onToggle(tile.concept_id)}
            onDetail={onDetail ? (opener) => onDetail(tile.concept_id, opener) : undefined}
            className={cn(
              "snap-start",
              expanded ? "w-[calc((100%-2.25rem)/4)]" : "w-65.5 shrink-0",
            )}
          />
        ))}
      </div>
    </section>
  );
}
