"use client";

/**
 * The selection tray (`Quiz Launcher 7.dc.html`, frames 7.4 and 7.7): what is
 * chosen so far, and the one button that carries it to Setup.
 *
 * Three chips fit. Past three it shows two and "+N more", so the button never
 * has to share its row with a wall of names. It is only there once something
 * is chosen: an empty tray would be a button that cannot be pressed.
 *
 * A chip is the quiz's own concept chip (kit `Pill` with its dot) holding a
 * remove button; that button and "Set up quiz" are `ui/Button`s.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/Button";
import { cn } from "@/lib/cn";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { Pill, quizStyles as q } from "../kit";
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
            <Pill
              key={id}
              dot={tile ? CONCEPT_DOT[tierOf(tile.mastery)] : undefined}
              className="shrink-0 pr-1"
              testid={`quiz-v2-builder-chip-${id}`}
            >
              {name}
              <Button
                variant="ghost"
                size="sm"
                onClick={() => onRemove(id)}
                aria-label={`Remove ${name}`}
                className="size-5 justify-center rounded-full p-0 text-text-muted hover:text-text"
              >
                <Icon name="x" size={10} />
              </Button>
            </Pill>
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
      <Button
        variant="primary"
        size="lg"
        onClick={onSetUp}
        // h-10: the quiz's large key (kit `Raised`), a pixel over `.btn--lg`.
        className={cn("h-10 justify-center whitespace-nowrap", "[--raise:var(--raise-accent)]", q.raised)}
        data-testid="quiz-v2-builder-setup"
      >
        Set up quiz
        <Icon name="chevron-right" size={14} />
      </Button>
    </div>
  );
}
