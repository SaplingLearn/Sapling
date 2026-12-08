"use client";

/**
 * A concept on the Builder's shelves (`Quiz Launcher 7.dc.html`, the card in
 * every By-unit frame).
 *
 * The card is a checkbox: pressing it adds the concept to the tray. Opening
 * the concept's detail is a second, separate control in its corner, because a
 * button inside a checkbox is two controls fighting over one click.
 *
 * It is the app's card (a panel, a hairline border, the large radius) and it
 * stays where it is: nothing lifts on hover or sinks on press. Its tick is
 * `ui/Menu`'s `CheckBox`, its exam tag a `ui/Chip`, and the detail opener a
 * `ui/Button`.
 */

import React from "react";

import { ConceptNode } from "@/components/graph/ConceptNode";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { CheckBox } from "@/components/ui/Menu";
import { cn } from "@/lib/cn";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { quizStyles as q } from "../kit";
import { flagOf, tierOf } from "../setup/ConceptCard";
import type { Tier } from "../setup/ConceptCard";
import { statusLine } from "./builderModel";

const STATUS_TEXT: Record<Tier, string> = {
  mastered: "text-sap-600",
  learning: "text-warn",
  struggling: "text-err",
  new: "text-text-muted",
};

/** The graph's own word for a tier; Setup's "new" is its "unexplored". */
export function graphTier(mastery: number): string {
  const tier = tierOf(mastery);
  return tier === "new" ? "unexplored" : tier;
}

/** The concept's blob, the same mark the knowledge graph draws. */
export function Mark({
  tile,
  size,
  badge = true,
}: {
  tile: QuizV2ConceptTile;
  size: number;
  /** The "!" and clock badges, which are the flag in one glance. */
  badge?: boolean;
}) {
  const flag = flagOf(tile);
  return (
    <span
      className="relative grid shrink-0 place-items-center"
      // Runtime: the mark is drawn at the caller's size.
      style={{ width: size + 4, height: size + 4 }}
    >
      <ConceptNode
        size={size}
        mastery={tile.mastery}
        tier={graphTier(tile.mastery)}
        courseColor="var(--sap-500)"
        nodeId={tile.concept_id}
      />
      {flag?.label === "Ready to learn" && (
        <span
          aria-hidden="true"
          className="absolute inset-0 rounded-full border-2 border-dashed border-info"
        />
      )}
      {badge && flag?.label === "Weak point" && (
        <span
          aria-hidden="true"
          className="absolute -right-0.75 -top-0.75 grid size-3.75 place-items-center rounded-full bg-state-struggle text-2xs font-bold text-text-on-fill ring-2 ring-bg-panel"
        >
          !
        </span>
      )}
      {badge && flag?.label === "Going stale" && (
        <span
          aria-hidden="true"
          className="absolute -right-0.75 -top-0.75 grid size-3.75 place-items-center rounded-full bg-state-progress text-2xs font-bold text-text-on-fill ring-2 ring-bg-panel"
        >
          ◷
        </span>
      )}
    </span>
  );
}

export function BuilderCard({
  tile,
  on,
  onToggle,
  onDetail,
  className,
}: {
  tile: QuizV2ConceptTile;
  on: boolean;
  onToggle: () => void;
  /** Gets the button, so focus can return to it when the detail closes. */
  onDetail?: (opener: HTMLElement) => void;
  className?: string;
}) {
  const tier = tierOf(tile.mastery);
  const flag = flagOf(tile);
  const weak = flag?.label === "Weak point";
  const stale = flag?.label === "Going stale";
  const ready = flag?.label === "Ready to learn";
  return (
    <div className={cn("relative", className)}>
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        onClick={onToggle}
        className={cn(
          "flex min-h-25 w-full gap-3 rounded-lg border py-3.5 pl-3 pr-3.5 text-left",
          "transition-[transform,background-color,border-color] duration-(--dur-fast) hover:-translate-y-0.5 active:translate-y-0.5",
          q.raisedCard,
          on
            ? "border-accent bg-accent-soft [--raise:var(--brand-forest)]"
            : weak
              ? "border-err-soft bg-err-soft/50 [--raise:var(--err-soft)]"
              : stale
                ? "border-warn-soft bg-warn-soft/50 [--raise:var(--warn-soft)]"
                : "border-border bg-bg-panel hover:border-border-strong [--raise:var(--raise-neutral)]",
        )}
        data-testid={`quiz-v2-builder-concept-${tile.concept_id}`}
      >
        <Mark tile={tile} size={32} />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5 pr-5.5">
          <span className="text-pretty text-lg font-semibold leading-snug text-text">
            {tile.name}
          </span>
          {tile.unit && <span className="text-sm text-text-muted">{tile.unit}</span>}
          <span
            className={cn(
              "text-sm font-semibold",
              weak ? "text-err" : stale ? "text-warn-ink" : ready ? "text-info" : STATUS_TEXT[tier],
            )}
          >
            {statusLine(tile)}
          </span>
          {(tile.exams?.length ?? 0) > 0 && (
            <Chip className="mt-1.5 self-start">{tile.exams![0]}</Chip>
          )}
        </span>
        <span className="absolute right-3 top-3">
          <CheckBox checked={on} />
        </span>
      </button>
      {onDetail && (
        <Button
          variant="ghost"
          size="sm"
          onClick={(e) => onDetail(e.currentTarget)}
          aria-label={`About ${tile.name}`}
          aria-haspopup="dialog"
          className="absolute bottom-3 right-3 size-6 justify-center rounded-full p-0 font-semibold text-text-muted hover:text-text"
          data-testid={`quiz-v2-builder-detail-${tile.concept_id}`}
        >
          i
        </Button>
      )}
    </div>
  );
}
