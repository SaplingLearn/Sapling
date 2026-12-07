"use client";

/**
 * The selection tray (`Quiz Launcher 7.dc.html`, frames 7.4 and 7.7): what is
 * chosen so far, and the one button that carries it to Setup.
 *
 * Three chips fit. Past three it shows two and "+N more", so the button never
 * has to share its row with a wall of names. It is only there once something
 * is chosen: an empty tray would be a button that cannot be pressed.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { quizStyles as q } from "../kit";
import { CONCEPT_DOT, tierOf } from "../setup/ConceptCard";

export function BuilderTray({
  selected,
  byId,
  onRemove,
  onSetUp,
}: {
  selected: string[];
  byId: Map<string, QuizV2ConceptTile>;
  onRemove: (id: string) => void;
  onSetUp: () => void;
}) {
  const more = selected.length > 3;
  const shown = selected.slice(0, more ? 2 : 3);
  return (
    <div
      aria-label="Selection"
      role="region"
      className="sticky bottom-0 z-30 grid h-23 grid-cols-[minmax(0,1fr)_auto] items-center gap-5 border-t border-border bg-bg-panel"
      data-testid="quiz-v2-builder-tray"
    >
      <div className="flex min-w-0 items-center gap-1.5 overflow-hidden">
        {shown.map((id) => {
          const tile = byId.get(id);
          const name = tile?.name ?? id;
          return (
            <span
              key={id}
              className="inline-flex h-7.5 shrink-0 items-center gap-1.5 rounded-full border border-border bg-bg-subtle pl-2.5 pr-1.5 text-md font-medium whitespace-nowrap"
              data-testid={`quiz-v2-builder-chip-${id}`}
            >
              <span
                aria-hidden="true"
                className="size-2 rounded-full"
                // Runtime: the concept's tier colour.
                style={{ background: tile ? CONCEPT_DOT[tierOf(tile.mastery)] : undefined }}
              />
              {name}
              <button
                type="button"
                onClick={() => onRemove(id)}
                aria-label={`Remove ${name}`}
                className="grid size-5 place-items-center rounded-full text-text-muted hover:bg-bg-soft"
              >
                <Icon name="close" size={9} />
              </button>
            </span>
          );
        })}
        {more && (
          <span
            className="whitespace-nowrap pl-1 text-md font-semibold text-text-dim"
            data-testid="quiz-v2-builder-tray-more"
          >
            +{selected.length - 2} more
          </span>
        )}
      </div>
      <button
        type="button"
        onClick={onSetUp}
        className={cn(
          "inline-flex h-12 min-w-60 items-center justify-center gap-3 rounded-xl bg-brand-forest px-8 text-xl font-bold whitespace-nowrap text-text-on-fill",
          "[--raise:var(--raise-accent)]",
          q.raised,
        )}
        data-testid="quiz-v2-builder-setup"
      >
        Set up quiz
        <Icon name="chevron-right" size={15} />
      </button>
    </div>
  );
}
