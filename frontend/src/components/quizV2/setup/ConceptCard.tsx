"use client";

/**
 * A concept on the Setup screen (`Quiz Setup.dc.html` frames 1–3).
 *
 * Two things sit side by side on this card and the handoff is emphatic that
 * they must not be confused: the mastery TIER, which is always shown as a
 * coloured pill, and the FLAG — weak point, going stale, ready to learn —
 * which is an icon and neutral text. A flag rendered as a pill would read as
 * a fifth tier, and "Weak point" is not a level; it is a reason to pick this
 * concept today.
 *
 * The bar is the number behind the pill. A student comparing two concepts is
 * choosing what to spend twenty minutes on, and "Struggling" alone does not
 * separate 12% from 44%.
 */

import React from "react";

import { ConceptNode } from "@/components/graph/ConceptNode";
import { cn } from "@/lib/cn";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import type { ArtName } from "../artPaths";
import { QuizArt, quizStyles as q } from "../kit";

export type Tier = "mastered" | "learning" | "struggling" | "new";

/** The handoff's thresholds, and the app's: `shown_mastery` is the same
 *  number the knowledge map bands, so the words have to match it. */
export function tierOf(mastery: number): Tier {
  if (mastery >= 0.75) return "mastered";
  if (mastery >= 0.45) return "learning";
  if (mastery >= 0.1) return "struggling";
  return "new";
}

export const TIER_LABEL: Record<Tier, string> = {
  mastered: "Mastered",
  learning: "Learning",
  struggling: "Struggling",
  new: "New",
};

/** The tier's colour as a VALUE rather than a class, for the places that
 *  paint one dot at a runtime colour (the session's concept chip). */
export const CONCEPT_DOT: Record<Tier, string> = {
  mastered: "var(--state-mastery)",
  learning: "var(--state-progress)",
  struggling: "var(--state-struggle)",
  new: "var(--state-neutral)",
};

const TIER_PILL: Record<Tier, string> = {
  mastered: "bg-sap-100 text-sap-800",
  learning: "bg-warn-soft text-warn",
  struggling: "bg-err-soft text-err",
  new: "bg-bg-subtle text-text-muted",
};

const TIER_BAR: Record<Tier, string> = {
  mastered: "bg-state-mastery",
  learning: "bg-state-progress",
  struggling: "bg-state-struggle",
  new: "bg-state-neutral",
};

export interface ConceptFlag {
  label: string;
  /** A text mark for callers that cannot draw the artwork (the Builder's tiles). */
  glyph: string;
  /** The design's own artwork for it (`error`, `clock`, `leaf`). */
  art: ArtName;
  /** The icon's colour. The words beside it stay neutral. */
  tone: string;
}

/**
 * The one flag worth showing, in the order that decides what to study.
 *
 * A concept can be several of these at once. Showing them all would turn a
 * card into a list; showing the most urgent is the decision the student is
 * actually making.
 */
export function flagOf(tile: QuizV2ConceptTile): ConceptFlag | null {
  if (tile.misconception) return { label: "Weak point", glyph: "!", art: "error", tone: "text-err" };
  if (tile.stale) return { label: "Going stale", glyph: "◷", art: "clock", tone: "text-warn" };
  if (tile.mastery === 0) return { label: "Ready to learn", glyph: "✦", art: "leaf", tone: "text-info" };
  return null;
}

/** The tile behind the blob is the tier pill's own fill, as drawn. */
const TIER_ART: Record<Tier, string> = {
  mastered: "bg-sap-100",
  learning: "bg-warn-soft",
  struggling: "bg-err-soft",
  new: "bg-bg-subtle",
};

/** `ConceptNode` speaks the graph's tier names, where this screen's "new"
 *  is the graph's "unexplored". */
const GRAPH_TIER: Record<Tier, string> = {
  mastered: "mastered",
  learning: "learning",
  struggling: "struggling",
  new: "unexplored",
};

/** The concept's hand-drawn mark, the one the tree draws, so a concept
 *  looks the same here as on the map. */
function Blob({
  tile,
  tier,
  size,
}: {
  tile: QuizV2ConceptTile;
  tier: Tier;
  size: number;
}) {
  return (
    <ConceptNode
      size={size}
      mastery={tile.mastery}
      tier={GRAPH_TIER[tier]}
      courseColor="var(--state-mastery)"
      nodeId={tile.concept_id}
    />
  );
}

export function ConceptCard({
  tile,
  onRemove,
}: {
  tile: QuizV2ConceptTile;
  /** Absent on the last one: a quiz about nothing is not a quiz. */
  onRemove?: () => void;
}) {
  const tier = tierOf(tile.mastery);
  const flag = flagOf(tile);
  const pct = Math.round(tile.mastery * 100);
  return (
    <div
      className="relative flex flex-col gap-3 rounded-md border-[1.5px] border-border bg-bg-panel p-3.5"
      data-testid={`quiz-v2-setup-concept-${tile.concept_id}`}
    >
      <div className="flex min-h-11 items-center gap-3 pr-6">
        <span
          className={cn("grid size-11 shrink-0 place-items-center rounded-sm", TIER_ART[tier])}
        >
          <Blob tile={tile} tier={tier} size={30} />
        </span>
        <span
          title={tile.name}
          className="line-clamp-2 min-w-0 flex-1 text-base font-bold leading-tight"
        >
          {tile.name}
        </span>
      </div>
      {/* `min-h`, not a fixed `h-5` with `overflow-hidden`: the flag's
          glyph is taller than the 12px text beside it, so a hard 20px row
          clipped the top and bottom off "Ready to learn". The row still
          reserves its height so cards line up when a concept has no
          flag. */}
      <span className="flex min-h-5 flex-wrap items-center gap-x-2.5 gap-y-1">
        <span
          className={cn(
            "inline-flex h-5 items-center rounded-full px-2 text-xs font-semibold",
            TIER_PILL[tier],
          )}
          data-testid={`quiz-v2-setup-tier-${tile.concept_id}`}
        >
          {TIER_LABEL[tier]}
        </span>
        {flag && (
          <span
            className="inline-flex items-center gap-1.5 text-sm font-medium text-text"
            data-testid={`quiz-v2-setup-flag-${tile.concept_id}`}
          >
            <QuizArt name={flag.art} size={12} className={flag.tone} />
            {flag.label}
          </span>
        )}
      </span>
      <div className="flex items-center gap-2">
        <span className="text-sm text-text-dim">Mastery</span>
        <span className="h-1.5 flex-1 overflow-hidden rounded-xs bg-bg-subtle">
          <span
            className={cn("block h-full rounded-xs", TIER_BAR[tier])}
            // Runtime: the meter.
            style={{ width: `${pct}%` }}
          />
        </span>
        <span className="text-sm font-semibold tabular-nums text-text">{pct}%</span>
      </div>
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${tile.name}`}
          className="absolute right-2 top-2 grid size-7 place-items-center rounded-full text-text-muted hover:bg-bg-subtle"
          data-testid={`quiz-v2-setup-remove-${tile.concept_id}`}
        >
          <QuizArt name="cross" size={10} />
        </button>
      )}
    </div>
  );
}

/** "Add to this quiz": a concept the student has NOT picked, with the reason
 *  it is being offered. The reason is the point — a bare list of names is a
 *  second picker, not a suggestion. */
export function SuggestionCard({
  tile,
  reason,
  onAdd,
}: {
  tile: QuizV2ConceptTile;
  reason: string;
  onAdd: () => void;
}) {
  const tier = tierOf(tile.mastery);
  return (
    <button
      type="button"
      onClick={onAdd}
      className={cn(
        "flex items-center gap-3 rounded-md border-[1.5px] border-border bg-bg-panel p-3.5 text-left",
        q.raisedSm,
        "[--raise:var(--raise-neutral)]",
      )}
      data-testid={`quiz-v2-setup-add-${tile.concept_id}`}
    >
      <Blob tile={tile} tier={tier} size={36} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-base font-semibold">{tile.name}</span>
        <span className="text-sm font-medium text-text-muted">{reason}</span>
      </span>
      <span
        aria-hidden="true"
        className="grid size-7 shrink-0 place-items-center rounded-full border-[1.5px] border-sap-200 bg-sap-100 text-accent"
      >
        <QuizArt name="plus" size={12} />
      </span>
    </button>
  );
}

/**
 * Why a concept is being offered.
 *
 * Derived from the tile rather than written by the server, because these are
 * the same three facts the card's flag uses and a second vocabulary for them
 * would be a second thing to keep true.
 */
export function reasonFor(tile: QuizV2ConceptTile): string {
  const flag = flagOf(tile);
  if (flag) return flag.label;
  return TIER_LABEL[tierOf(tile.mastery)];
}
