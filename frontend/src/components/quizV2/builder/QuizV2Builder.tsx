"use client";

/**
 * The Quiz Builder (Phase 3 step 12; `Quiz Launcher 7.dc.html`; spec §9.1).
 *
 * The screen before Setup: a whole course laid out by unit, concepts picked
 * by clicking them, and one button at the bottom that carries the selection
 * forward. §9.1's first lane — Study hub → Quiz Builder → **Set up quiz** →
 * Quiz Setup.
 *
 * **Browsing and configuring are different jobs.** Setup asks "how should
 * this quiz work"; the Builder asks "what is this quiz about". Putting them
 * on one screen was the shape that made both worse: a student scanning
 * thirty concepts does not want a length picker in the corner, and a
 * student who already knows their topic does not want to scroll past the
 * whole course to reach Start.
 *
 * **The shelves are the roadmap's.** They come from the course outline, so
 * "Cell Division: 5" means the same five concepts here as on the Study hub.
 *
 * The handoff also offers a Map view of the same concepts. The app already
 * has that map — it is the dashboard's graph — so this links to it rather
 * than drawing a second one that could disagree with it.
 */

import React from "react";

import { cn } from "@/lib/cn";

import { quizStyles as q } from "../kit";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { flagOf, tierOf } from "../setup/ConceptCard";
import { UNSHELVED, examsIn, filtered, idsOf, shelves, statusLine } from "./builderModel";

const TIER_TEXT: Record<string, string> = {
  mastered: "text-sap-800",
  learning: "text-warn",
  struggling: "text-err",
  new: "text-text-muted",
};

function ConceptChip({
  tile,
  on,
  onToggle,
}: {
  tile: QuizV2ConceptTile;
  on: boolean;
  onToggle: () => void;
}) {
  const tier = tierOf(tile.mastery);
  const flag = flagOf(tile);
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={on}
      onClick={onToggle}
      className={cn(
        "relative flex min-h-25 w-full gap-3 rounded-md border p-3.5 pr-9 text-left transition-colors",
        on ? "border-accent bg-sap-100" : "border-border bg-bg-panel hover:bg-bg-subtle",
      )}
      data-testid={`quiz-v2-builder-concept-${tile.concept_id}`}
    >
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-start gap-1.5 text-base font-semibold leading-snug text-pretty">
          {/* INLINE, not positioned over the card. Absolutely placed it
              landed on the first letter of every name — the flag is a
              fact about the concept, so it reads beside the concept. */}
          {flag && (
            <span
              title={flag.label}
              aria-label={flag.label}
              role="img"
              className={cn(
                "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full text-2xs font-semibold text-bg",
                flag.label === "Weak point" ? "bg-err" : "bg-state-progress",
              )}
            >
              {flag.glyph}
            </span>
          )}
          {tile.name}
        </span>
        {tile.unit && <span className="text-sm text-text-muted">{tile.unit}</span>}
        <span className={cn("text-sm font-medium", TIER_TEXT[tier])}>{statusLine(tile)}</span>
        {(tile.exams?.length ?? 0) > 0 && (
          <span className="mt-1.5 self-start rounded-full bg-bg-subtle px-2 py-0.5 text-2xs uppercase tracking-wide text-text-dim">
            {tile.exams![0]}
          </span>
        )}
      </span>
      <span
        aria-hidden="true"
        className={cn(
          "absolute right-3 top-3 grid size-5 place-items-center rounded-xs border text-2xs",
          on ? "border-accent bg-accent text-bg" : "border-border bg-bg-panel",
        )}
      >
        {on ? "✓" : ""}
      </span>
    </button>
  );
}

export interface QuizV2BuilderProps {
  concepts: QuizV2ConceptTile[];
  /** The ids already in the tray. Owned by the caller, like Setup's. */
  selected: string[];
  /** Takes an UPDATER, not a list. Two clicks inside one render both read
   *  the same `selected` prop, so passing a computed array loses the first
   *  one — which is exactly what fast clicking through a shelf does. */
  onSelected: (update: (current: string[]) => string[]) => void;
  /** "Set up quiz": carries the tray to Setup. */
  onSetUp: () => void;
  courseLabel?: string;
  backLabel?: string;
  onBack?: () => void;
  /** The dashboard's graph — the map view, rather than a second one. */
  onMap?: () => void;
  /** §6.8's "Practice from your files", when it is reachable. */
  onFiles?: () => void;
  /** §16's quick reviews — what is due to be tested again. */
  onReviews?: () => void;
}

export function QuizV2Builder({
  concepts,
  selected,
  onSelected,
  onSetUp,
  courseLabel,
  backLabel,
  onBack,
  onMap,
  onFiles,
  onReviews,
}: QuizV2BuilderProps) {
  const [query, setQuery] = React.useState("");
  const [exam, setExam] = React.useState<string | null>(null);

  const exams = examsIn(concepts);
  const visible = filtered(concepts, query, exam);
  const racks = shelves(visible);
  const byId = new Map(concepts.map((c) => [c.concept_id, c]));

  const toggle = (id: string) =>
    onSelected((cur) => (cur.includes(id) ? cur.filter((s) => s !== id) : [...cur, id]));

  const quizUnit = (ids: string[]) => {
    // Adds the shelf rather than replacing the tray: a student who picked
    // two concepts and then pressed "Quiz unit" meant "and these too".
    onSelected((cur) => [...cur, ...ids.filter((id) => !cur.includes(id))]);
  };

  return (
    <div className="flex flex-col gap-6 pb-28" data-testid="quiz-v2-builder">
      <header className="flex flex-wrap items-center gap-4">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-9 items-center gap-1 rounded-xs px-2 text-md text-text-muted hover:bg-bg-subtle hover:text-text"
            data-testid="quiz-v2-builder-back"
          >
            ‹ {backLabel ?? "Back"}
          </button>
        )}
        <h1 className="font-serif text-3xl text-text">Quiz Builder</h1>
        {courseLabel && (
          <span className="rounded-full border border-border bg-bg-panel px-3 py-1 text-md font-medium text-text">
            {courseLabel}
          </span>
        )}
        <span className="flex-1" />
        {/* §16, beside Practice from your files: both are ways INTO a quiz
            that skip the picker, and a student clearing a backlog should
            not have to build one concept at a time. */}
        {onReviews && (
          <button
            type="button"
            onClick={onReviews}
            className={cn(
              "inline-flex h-11 items-center gap-2 rounded-md border-[1.5px] border-border bg-bg-panel px-4.5 text-base font-semibold text-text",
              "[--raise:var(--raise-neutral)]",
              q.raised,
            )}
            data-testid="quiz-v2-builder-reviews"
          >
            Quick reviews
          </button>
        )}
        {onFiles && (
          <button
            type="button"
            onClick={onFiles}
            className={cn(
              "inline-flex h-11 items-center gap-2 rounded-md border-[1.5px] border-accent bg-accent-soft px-4.5 text-base font-semibold text-accent",
              "[--raise:var(--sap-300)]",
              q.raised,
            )}
            data-testid="quiz-v2-builder-files"
          >
            Practice from your files
          </button>
        )}
      </header>

      <div className="flex flex-wrap items-center gap-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search concepts or describe what you need…"
          aria-label="Search concepts"
          className={cn(
            "h-12 min-w-0 flex-1 rounded-md border-[1.5px] border-border bg-bg-panel px-4.5 text-base text-text",
            "[--raise:var(--raise-neutral)] placeholder:text-text-muted focus-visible:border-accent focus-visible:outline-none",
            q.raised,
          )}
          data-testid="quiz-v2-builder-search"
        />
        {exams.length > 0 && (
          <label className="flex items-center gap-2 text-md text-text-muted">
            Focus on
            <select
              value={exam ?? ""}
              onChange={(e) => setExam(e.target.value || null)}
              className={cn(
              "h-12 rounded-md border-[1.5px] border-border bg-bg-panel px-3.5 text-base font-semibold text-text",
              "[--raise:var(--raise-neutral)]",
              q.raised,
            )}
              data-testid="quiz-v2-builder-focus"
            >
              <option value="">All material</option>
              {exams.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
        )}
        {onMap && (
          <button
            type="button"
            onClick={onMap}
            className={cn(
              "h-12 rounded-md border-[1.5px] border-border bg-bg-panel px-4.5 text-base font-semibold text-text",
              "[--raise:var(--raise-neutral)]",
              q.raised,
            )}
            data-testid="quiz-v2-builder-map"
          >
            Map
          </button>
        )}
      </div>

      {racks.length === 0 ? (
        <p className="text-base text-text-muted" data-testid="quiz-v2-builder-empty">
          {concepts.length === 0
            ? "No concepts on this course yet. Upload something and they will appear here."
            : "Nothing matches that. Try a different search, or clear the focus."}
        </p>
      ) : (
        racks.map((shelf) => (
          <section
            key={shelf.name}
            className="flex flex-col gap-2.5"
            data-testid={`quiz-v2-builder-shelf-${shelf.name}`}
          >
            <div className="flex min-h-9 flex-wrap items-center gap-3">
              <h2 className="font-serif text-xl text-text">
                {shelf.name}: {shelf.tiles.length}
              </h2>
              {shelf.name !== UNSHELVED && (
                <span className="flex w-42 items-center gap-2">
                  <span className="h-1.5 flex-1 overflow-hidden rounded-xs bg-bg-subtle">
                    <span
                      className="block h-full rounded-xs bg-accent"
                      // Runtime: the shelf's mean mastery.
                      style={{ width: `${Math.round(shelf.progress * 100)}%` }}
                    />
                  </span>
                  <span className="text-sm tabular-nums text-text-dim">
                    {Math.round(shelf.progress * 100)}%
                  </span>
                </span>
              )}
              {shelf.exams.map((name) => (
                <span
                  key={name}
                  className="rounded-full bg-bg-subtle px-2 py-0.5 text-2xs uppercase tracking-wide text-text-dim"
                >
                  {name}
                </span>
              ))}
              <span className="flex-1" />
              <button
                type="button"
                onClick={() => quizUnit(idsOf(shelf))}
                className={cn(
                  "h-10 rounded-md border-[1.5px] border-border bg-bg-panel px-4 text-base font-semibold text-accent",
                  "[--raise:var(--raise-neutral)]",
                  q.raisedSm,
                )}
                data-testid={`quiz-v2-builder-quiz-unit-${shelf.name}`}
              >
                Quiz unit
              </button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {shelf.tiles.map((tile) => (
                <ConceptChip
                  key={tile.concept_id}
                  tile={tile}
                  on={selected.includes(tile.concept_id)}
                  onToggle={() => toggle(tile.concept_id)}
                />
              ))}
            </div>
          </section>
        ))
      )}

      {/* The tray. Fixed, because the shelves are longer than the screen and
          a student who picked a concept at the top needs to know it is still
          there when they reach the bottom. */}
      <div
        className="fixed inset-x-0 bottom-0 z-10 flex items-center gap-3 border-t border-border bg-bg-panel px-6 py-3.5"
        data-testid="quiz-v2-builder-tray"
      >
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
          {selected.length === 0 ? (
            <span className="text-md text-text-muted">
              Click concepts to add them, then press Set up quiz.
            </span>
          ) : (
            selected.map((id) => (
              <span
                key={id}
                className="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-bg-subtle pl-2.5 pr-1.5 text-md"
                data-testid={`quiz-v2-builder-chip-${id}`}
              >
                {byId.get(id)?.name ?? id}
                <button
                  type="button"
                  onClick={() => toggle(id)}
                  aria-label={`Remove ${byId.get(id)?.name ?? id}`}
                  className="grid size-5 place-items-center rounded-full text-text-muted hover:bg-bg-panel"
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>
        <button
          type="button"
          onClick={onSetUp}
          disabled={selected.length === 0}
          className="inline-flex h-12 items-center rounded-md bg-accent px-7 text-base font-semibold text-bg disabled:opacity-50"
          data-testid="quiz-v2-builder-setup"
        >
          Set up quiz
        </button>
      </div>
    </div>
  );
}
