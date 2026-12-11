"use client";
/**
 * The "Pick up where you left off" card (`Study Hub v3`, frame
 * `11-hub-resume`): a quiz icon, "<scope> quiz", "Question 5 of 12 · Paused 2
 * hours ago", a progress bar and a Resume quiz button, in one compact row. The frame
 * has no dismiss control, so this has none: a half-finished quiz is offered
 * until it is finished or expires. It sits on the Quizzes page; the Study hub
 * itself no longer shows it (owner, 2026-12-10).
 */

import React from "react";

import { Icon } from "../Icon";
import { Glyph, TOOL } from "./hubUi";

export function HubResumeCard({ title, done, total, pausedLabel, onResume }: {
  /** "Cell Division quiz". */
  title: string;
  done: number;
  total: number;
  /** "Paused 2 hours ago", phrased by the caller. */
  pausedLabel?: string;
  onResume: () => void;
}) {
  // The question they are ON, not the count behind them.
  const at = Math.min(done + 1, total);
  const look = TOOL.quiz;
  return (
    <section aria-label="Unfinished quiz">
      {/* One compact row, so the card never pushes the page down: the quiz
          icon, the title over "Question 5 of 12 · Paused 2 hours ago" and a
          thin progress bar, and Resume quiz at the end (under them, on the
          right, when the column is too narrow for one row). */}
      <div className="card flex min-w-0 flex-wrap items-center gap-3 px-4 py-3" data-testid="quiz-v2-resume-card">
        <span className="flex min-w-[14rem] flex-1 items-center gap-3">
          <span className="grid size-9 shrink-0 place-items-center rounded-sm" style={{ background: look.bg, color: look.fg }}>
            <Glyph name={look.icon} size={18} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="label-micro">Pick up where you left off</span>
            <span className="truncate text-md font-semibold leading-snug text-text" data-testid="quiz-v2-resume-title">{title}</span>
            <span className="truncate text-sm text-text-muted" data-testid="quiz-v2-resume-progress">
              Question {at} of {total}
              {pausedLabel ? ` · ${pausedLabel}` : ""}
            </span>
            <span
              role="progressbar"
              aria-label={`${done} of ${total} answered`}
              aria-valuenow={done}
              aria-valuemin={0}
              aria-valuemax={total}
              className="h-1 overflow-hidden rounded-full bg-bg-soft"
            >
              <span
                className="block h-full rounded-full bg-brand-forest"
                // Runtime: how far in they actually got.
                style={{ width: `${total > 0 ? Math.round((done / total) * 100) : 0}%` }}
              />
            </span>
          </span>
        </span>
        <button
          type="button"
          onClick={onResume}
          className="ml-auto flex h-9 shrink-0 items-center gap-1.5 rounded-sm bg-brand-forest px-3.5 text-sm font-semibold text-white hover:opacity-90"
          data-testid="quiz-v2-resume"
        >
          Resume quiz
          <Icon name="chev" size={12} />
        </button>
      </div>
    </section>
  );
}
