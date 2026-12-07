"use client";

/**
 * A concept's detail (`Quiz Launcher 7.dc.html`, frames 7.8 and 7.9): the
 * 420px panel that slides in over the right edge.
 *
 * It is a dialog that does not take the page: the shelves behind it stay
 * usable, so it is not modal and does not trap Tab, but it does what a
 * dialog owes a keyboard. Focus moves in when it opens, Escape closes it, and
 * focus goes back to the control that opened it.
 *
 * Only what the setup payload can vouch for is drawn unconditionally. "Where
 * you stand" and "Prerequisites" come from the learner model and arrive as
 * `detail`; with none, those two sections are not drawn rather than guessed
 * at.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { quizStyles as q } from "../kit";
import { CONCEPT_DOT, TIER_LABEL, flagOf, tierOf } from "../setup/ConceptCard";
import { Mark } from "./BuilderCard";
import { appearsOn } from "./builderModel";
import type { BuilderDetail } from "./builderModel";

const FLAG_PILL: Record<string, string> = {
  "Weak point": "bg-err-soft text-err",
  "Going stale": "bg-warn-soft text-warn",
  "Ready to learn": "bg-info-soft text-info",
};

const LABEL = "text-2xs uppercase tracking-wider text-text-muted";

export function ConceptDetail({
  tile,
  detail,
  selected,
  trayOpen,
  opener,
  onClose,
  onToggle,
  onQuiz,
  onGuide,
}: {
  tile: QuizV2ConceptTile;
  detail?: BuilderDetail;
  selected: boolean;
  /** The tray is up, so the panel stops above it. */
  trayOpen: boolean;
  opener: HTMLElement | null;
  onClose: () => void;
  /** Adds the concept and, when included, its prerequisites; or, when it is
   *  already chosen, takes out just the concept. */
  onToggle: (ids: string[]) => void;
  onQuiz: (ids: string[]) => void;
  onGuide?: () => void;
}) {
  const prereqs = detail?.prerequisites ?? [];
  const [include, setInclude] = React.useState(true);
  const close = React.useRef<HTMLButtonElement>(null);
  const titleId = React.useId();
  const tier = tierOf(tile.mastery);
  const flag = flagOf(tile);
  const exams = tile.exams ?? [];

  // Reset with the concept: a switch left off for Meiosis is not a decision
  // about Osmosis.
  React.useEffect(() => setInclude(true), [tile.concept_id]);

  React.useEffect(() => {
    close.current?.focus();
    return () => {
      if (opener?.isConnected) opener.focus();
    };
  }, [opener]);

  const ids = [tile.concept_id, ...(include ? prereqs.map((p) => p.concept_id) : [])];

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-labelledby={titleId}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
      className={cn(
        "fixed right-0 top-0 z-25 flex w-105 max-w-full flex-col gap-5.5 overflow-y-auto overflow-x-hidden border-l border-border bg-bg-panel px-7 py-6 shadow-lg",
        trayOpen ? "bottom-23" : "bottom-0",
      )}
      data-testid="quiz-v2-builder-detail"
    >
      <button
        ref={close}
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="absolute right-4 top-4 grid size-8 place-items-center rounded-md text-text-dim hover:bg-bg-soft"
        data-testid="quiz-v2-builder-detail-close"
      >
        <Icon name="close" size={13} />
      </button>

      <div className="flex flex-col gap-2">
        <span className="grid size-16 place-items-center rounded-full bg-bg-subtle">
          <Mark tile={tile} size={50} />
        </span>
        <h2
          id={titleId}
          className="mt-1.5 font-serif text-3xl font-medium leading-tight text-text"
        >
          {tile.name}
        </h2>
        {tile.unit && <span className="text-md text-text-muted">{tile.unit}</span>}
      </div>

      <div className="flex flex-wrap gap-1.5" data-testid="quiz-v2-builder-detail-pills">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-bg-soft px-2.5 py-0.75 text-xs uppercase tracking-wide text-text-dim">
          <span
            aria-hidden="true"
            className="size-1.75 rounded-full"
            // Runtime: the tier's colour.
            style={{ background: CONCEPT_DOT[tier] }}
          />
          {TIER_LABEL[tier]}
        </span>
        {flag && (
          <span
            className={cn(
              "inline-flex items-center rounded-full px-2.5 py-0.75 text-xs uppercase tracking-wide",
              FLAG_PILL[flag.label],
            )}
          >
            {flag.label}
          </span>
        )}
        {exams.map((name) => (
          <span
            key={name}
            className="inline-flex items-center rounded-full border border-accent-border bg-accent-soft px-2.5 py-0.75 text-xs uppercase tracking-wide text-sap-600"
          >
            On {name}
          </span>
        ))}
      </div>

      {detail?.standing && (
        <div className="flex flex-col gap-1.5">
          <span className={LABEL}>Where you stand</span>
          <p className="text-pretty text-lg leading-relaxed text-text">{detail.standing}</p>
        </div>
      )}

      {prereqs.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className={LABEL}>Prerequisites</span>
          {prereqs.map((p) => {
            const t = tierOf(p.mastery);
            return (
              <div
                key={p.concept_id}
                className="flex items-center gap-2.5 rounded-md bg-bg-subtle px-2.5 py-2"
                data-testid={`quiz-v2-builder-prereq-${p.concept_id}`}
              >
                <Mark
                  tile={{ ...tile, concept_id: p.concept_id, mastery: p.mastery, misconception: false, stale: false }}
                  size={24}
                  badge={false}
                />
                <span className="text-md font-semibold text-text">{p.name}</span>
                <span
                  className={cn(
                    "text-sm font-medium",
                    t === "struggling" ? "text-err" : "text-text-muted",
                  )}
                >
                  {TIER_LABEL[t]}
                </span>
              </div>
            );
          })}
          <div className="flex items-center justify-between gap-3 pt-0.5">
            <span id={`${titleId}-pre`} className="text-md font-medium text-text">
              Include prerequisites
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={include}
              aria-labelledby={`${titleId}-pre`}
              onClick={() => setInclude((v) => !v)}
              className={cn(
                "relative h-5 w-9 shrink-0 rounded-full transition-colors",
                include ? "bg-brand-forest-bright" : "bg-border-strong",
              )}
              data-testid="quiz-v2-builder-include-prereqs"
            >
              <span
                aria-hidden="true"
                className={cn(
                  "absolute top-0.5 size-4 rounded-full bg-bg-panel shadow-sm transition-[left]",
                  include ? "left-4.5" : "left-0.5",
                )}
              />
            </button>
          </div>
        </div>
      )}

      {exams.length > 0 && (
        <div className="flex items-center gap-2 text-lg text-text-dim">
          <Icon name="cal" size={14} />
          Appears on {appearsOn(exams)}.
        </div>
      )}

      <div className="mt-auto flex flex-col gap-2">
        <button
          type="button"
          onClick={() => onQuiz(ids)}
          className={cn(
            "inline-flex h-11 items-center justify-center rounded-md bg-brand-forest text-lg font-semibold text-text-on-fill",
            "[--raise:var(--raise-accent)]",
            q.raised,
          )}
          data-testid="quiz-v2-builder-detail-quiz"
        >
          Quiz this concept
        </button>
        <button
          type="button"
          onClick={() => onToggle(selected ? [tile.concept_id] : ids)}
          className={cn(
            "inline-flex h-10 items-center justify-center rounded-md border border-border-strong bg-bg-panel text-md font-medium text-text",
            "[--raise:var(--raise-neutral)]",
            q.raisedSm,
          )}
          data-testid="quiz-v2-builder-detail-toggle"
        >
          {selected ? "Remove from selection" : "Add to selection"}
        </button>
        {onGuide && (
          <button
            type="button"
            onClick={onGuide}
            className="self-center px-2.5 py-1.5 text-md font-semibold text-brand-forest hover:text-brand-forest-hover"
            data-testid="quiz-v2-builder-detail-guide"
          >
            Open in study guide
          </button>
        )}
      </div>
    </aside>
  );
}
