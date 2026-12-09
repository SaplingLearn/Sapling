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
 * That is why it is not `ui/Sheet`, which it otherwise looks like: a Sheet is
 * modal (a scrim, a focus trap, the page locked behind it), and here the
 * Map's marks and the tray's button are pressed while the panel is open, and
 * the panel stops above the tray. So the frame is drawn here on the Sheet's
 * surface (the panel colour, a hairline left border, the large shadow, its
 * padding), and everything in it is the house's: `ui/Button`, `ui/Chip`,
 * `ui/Switch`, `.label-micro`.
 *
 * Only what the setup payload can vouch for is drawn unconditionally. "Where
 * you stand" and "Prerequisites" come from the learner model and arrive as
 * `detail`; with none, those two sections are not drawn rather than guessed
 * at.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui/Button";
import { Chip } from "@/components/ui/Chip";
import { Switch } from "@/components/ui/Switch";
import { cn } from "@/lib/cn";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { quizStyles as q } from "../kit";
import { CONCEPT_DOT, TIER_LABEL, flagOf, tierOf } from "../setup/ConceptCard";
import { Mark } from "./BuilderCard";
import { appearsOn } from "./builderModel";
import type { BuilderDetail } from "./builderModel";

const FLAG_CHIP: Record<string, "err" | "warn" | "info"> = {
  "Weak point": "err",
  "Going stale": "warn",
  "Ready to learn": "info",
};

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
        "fixed right-0 top-0 z-25 flex w-105 max-w-full flex-col gap-5.5 overflow-y-auto overflow-x-hidden border-l border-border bg-bg-panel p-(--pad-lg) shadow-lg",
        trayOpen ? "bottom-23" : "bottom-0",
      )}
      data-testid="quiz-v2-builder-detail"
    >
      <Button
        ref={close}
        variant="ghost"
        size="sm"
        aria-label="Close"
        onClick={onClose}
        className="absolute right-4 top-4 size-9 justify-center p-0 text-text-muted hover:text-text"
        data-testid="quiz-v2-builder-detail-close"
      >
        <Icon name="x" size={16} />
      </Button>

      <div className="flex flex-col gap-2">
        <span className="grid size-16 place-items-center rounded-full bg-bg-subtle">
          <Mark tile={tile} size={50} />
        </span>
        <h2 id={titleId} className="h-serif mx-0 mb-0 mt-1.5 text-3xl text-text">
          {tile.name}
        </h2>
        {tile.unit && <span className="text-md text-text-muted">{tile.unit}</span>}
      </div>

      <div className="flex flex-wrap gap-1.5" data-testid="quiz-v2-builder-detail-pills">
        <Chip
          icon={
            <span
              aria-hidden="true"
              className="size-1.75 rounded-full"
              // Runtime: the tier's colour.
              style={{ background: CONCEPT_DOT[tier] }}
            />
          }
        >
          {TIER_LABEL[tier]}
        </Chip>
        {flag && <Chip variant={FLAG_CHIP[flag.label]}>{flag.label}</Chip>}
        {exams.map((name) => (
          <Chip key={name} variant="accent">
            On {name}
          </Chip>
        ))}
      </div>

      {detail?.standing && (
        <div className="flex flex-col gap-1.5">
          <span className="label-micro">Where you stand</span>
          <p className="m-0 text-pretty text-base leading-relaxed text-text">{detail.standing}</p>
        </div>
      )}

      {prereqs.length > 0 && (
        <div className="flex flex-col gap-2">
          <span className="label-micro">Prerequisites</span>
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
            <span className="text-md font-medium text-text">Include prerequisites</span>
            <Switch
              checked={include}
              onChange={setInclude}
              label="Include prerequisites"
              testid="quiz-v2-builder-include-prereqs"
            />
          </div>
        </div>
      )}

      {exams.length > 0 && (
        <div className="flex items-center gap-2 text-base text-text-dim">
          <Icon name="cal" size={14} />
          Appears on {appearsOn(exams)}.
        </div>
      )}

      <div className="mt-auto flex flex-col gap-2">
        <Button
          variant="primary"
          size="lg"
          onClick={() => onQuiz(ids)}
          // h-10: the quiz's large key (kit `Raised`), a pixel over `.btn--lg`.
          className={cn("h-10 justify-center", "[--raise:var(--raise-accent)]", q.raised)}
          data-testid="quiz-v2-builder-detail-quiz"
        >
          Quiz this concept
        </Button>
        <Button
          onClick={() => onToggle(selected ? [tile.concept_id] : ids)}
          className={cn("justify-center", "[--raise:var(--raise-neutral)]", q.raisedSm)}
          data-testid="quiz-v2-builder-detail-toggle"
        >
          {selected ? "Remove from selection" : "Add to selection"}
        </Button>
        {onGuide && (
          <Button
            variant="link"
            onClick={onGuide}
            className="mt-1 self-center"
            data-testid="quiz-v2-builder-detail-guide"
          >
            Open in study guide
          </Button>
        )}
      </div>
    </aside>
  );
}
