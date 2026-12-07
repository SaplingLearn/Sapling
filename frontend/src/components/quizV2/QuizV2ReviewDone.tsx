"use client";

/**
 * Quick review's finish screen (`Quick Reviews.dc.html`, frame
 * `16-review-done`; read-log §8.4).
 *
 * Every number on it is a prop, because the screen that mounts it owns the
 * session and this file owns only the drawing. Anything the frame shows
 * that the session may not know (the course, the time, XP, when each
 * concept comes back, the "worth a closer look" paragraph) is optional and
 * draws nothing when absent — an invented "6 min" is worse than no tile.
 *
 * Two owner decisions override the frame (takeover §10b, §5f): a quick
 * review gains AND loses XP like any quiz, so `xp` is signed and is not
 * promised to be positive, and nothing here says "no wager, no XP lost" or
 * shows old-XP copy.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";

import { QuizArt, Raised, quizStyles as s } from "./kit";

export type ReviewRating = "correct" | "missed";

export interface QuizV2ReviewDoneResult {
  concept: string;
  /** The question's prompt, when the screen has it. */
  prompt?: string;
  rating: ReviewRating;
  /** When it comes back ("In 5 days"), as the scheduler words it. Absent =
   *  the column draws nothing for this row. */
  next?: string;
}

export interface QuizV2ReviewDoneProps {
  results: QuizV2ReviewDoneResult[];
  /** "BIO 201" — the eyebrow's first half. */
  courseLabel?: string;
  /** Signed XP for the session. Negative is shown as a loss. */
  xp?: number;
  /** Whole minutes spent. */
  minutes?: number;
  /** Concepts whose next review moved out, of `results.length`. */
  keptFresh?: number;
  /** The repeated mistake, in plain words. Needs `closerLookConcept`. */
  closerLook?: string;
  closerLookConcept?: string;
  onQuizConcept?: () => void;
  onBackToLauncher?: () => void;
  onOpenStudyGuide?: () => void;
  onBackToHub?: () => void;
}

const RATING_CHIP: Record<ReviewRating, string> = {
  correct: "bg-sap-100 text-accent",
  missed: "bg-err-soft text-err",
};
const RATING_WORD: Record<ReviewRating, string> = { correct: "Correct", missed: "Missed" };

function signedXp(xp: number): string {
  if (xp < 0) return `−${Math.abs(xp).toLocaleString()} XP`;
  return `+${xp.toLocaleString()} XP`;
}

const EYEBROW = "text-2xs tracking-[0.14em] text-text-muted uppercase";

function Stat({
  tone,
  icon,
  value,
  label,
  testid,
}: {
  tone: string;
  icon: React.ReactNode;
  value: string;
  label: string;
  testid: string;
}) {
  return (
    <div className="flex min-w-0 items-center gap-3.5" data-testid={testid}>
      <span className={cn("grid size-12 shrink-0 place-items-center rounded-full", tone)}>
        {icon}
      </span>
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="font-serif text-[30px] leading-none font-semibold tracking-[-0.01em] whitespace-nowrap">
          {value}
        </span>
        <span className="text-md text-text-dim whitespace-nowrap">{label}</span>
      </span>
    </div>
  );
}

export function QuizV2ReviewDone({
  results,
  courseLabel,
  xp,
  minutes,
  keptFresh,
  closerLook,
  closerLookConcept,
  onQuizConcept,
  onBackToLauncher,
  onOpenStudyGuide,
  onBackToHub,
}: QuizV2ReviewDoneProps) {
  const total = results.length;
  const right = results.filter((r) => r.rating === "correct").length;
  const missed = total - right;
  const pct = total > 0 ? Math.round((right / total) * 100) : 0;
  const hasComeBack = results.some((r) => r.next);
  const hasLook = Boolean(closerLook && closerLookConcept);

  return (
    <div className="flex flex-col gap-10" data-testid="quiz-v2-review-done">
      <div className="flex items-end justify-between gap-6">
        <div className="flex flex-col gap-1.5">
          <span className={EYEBROW} data-testid="quiz-v2-review-done-eyebrow">
            {courseLabel ? `${courseLabel} · ` : ""}Quick review
          </span>
          <h1 className="m-0 font-serif text-[40px] leading-[1.1] font-medium tracking-[-0.02em] text-text">
            Quick review complete
          </h1>
        </div>
        {xp !== undefined && (
          <span
            className={cn(
              "inline-flex items-center gap-2.5 font-serif text-[40px] leading-none font-semibold tracking-[-0.02em] whitespace-nowrap",
              xp < 0 && "text-err",
            )}
            data-testid="quiz-v2-review-done-xp"
          >
            <svg width="26" height="26" viewBox="0 0 24 24" aria-hidden="true" className="text-xp-gold" fill="currentColor">
              <path d="M12 2l3 7h7l-5.5 4.5L18 21l-6-4-6 4 1.5-7.5L2 9h7z" />
            </svg>
            {signedXp(xp)}
          </span>
        )}
      </div>

      <section
        aria-label="Results"
        className="flex items-center gap-10 border-y border-border py-5"
        data-testid="quiz-v2-review-done-results"
      >
        <div className="flex shrink-0 flex-col gap-2.5 border-r border-border pr-10">
          <span className={EYEBROW}>Your answers</span>
          <div className="flex gap-1.5">
            {results.map((r, i) => (
              <span
                key={`${r.concept}-${i}`}
                role="img"
                aria-label={`${r.concept} ${RATING_WORD[r.rating]}`}
                data-testid={`quiz-v2-review-done-square-${i}`}
                className={cn(
                  "grid size-7.5 place-items-center rounded-md text-bg",
                  r.rating === "correct" ? "bg-state-mastery" : "bg-state-struggle",
                  s.sq,
                )}
              >
                <Icon name={r.rating === "correct" ? "art-check" : "x"} size={14} />
              </span>
            ))}
          </div>
          <span className="text-md text-text-dim" data-testid="quiz-v2-review-done-caption">
            {right} correct · {missed} missed
          </span>
        </div>
        <div className="grid min-w-0 flex-1 grid-cols-3 gap-6">
          <Stat tone="bg-sap-100 text-accent" icon={<Icon name="target" size={22} />} value={`${pct}%`} label="Answered correctly" testid="quiz-v2-review-done-pct" />
          {minutes !== undefined && (
            <Stat tone="bg-warn-soft text-warn" icon={<Icon name="clock" size={22} />} value={`${minutes} min`} label="Time spent" testid="quiz-v2-review-done-time" />
          )}
          {keptFresh !== undefined && (
            <Stat tone="bg-info-soft text-info" icon={<QuizArt name="leaf" size={22} />} value={`${keptFresh} of ${total}`} label="Concepts kept fresh" testid="quiz-v2-review-done-fresh" />
          )}
        </div>
      </section>

      {(hasComeBack || hasLook) && (
        <div className="grid grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] gap-16">
          {hasComeBack && (
            <section className="flex flex-col" data-testid="quiz-v2-review-done-comeback">
              <span className={cn(EYEBROW, "mb-1")}>When each comes back</span>
              {results.map((r, i) => (
                <div
                  key={`${r.concept}-${i}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto_100px] items-center gap-x-4.5 border-b border-border py-3.5"
                  data-testid={`quiz-v2-review-done-row-${i}`}
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="text-lg font-semibold text-text">{r.concept}</span>
                    {r.prompt && (
                      <span className="truncate text-md text-text-muted" title={r.prompt}>
                        {r.prompt}
                      </span>
                    )}
                  </span>
                  <span className={cn("rounded-full px-2.25 py-0.5 text-xs tracking-[0.02em] uppercase", RATING_CHIP[r.rating])}>
                    {RATING_WORD[r.rating]}
                  </span>
                  <span className="text-right text-base font-semibold whitespace-nowrap text-text-dim">
                    {r.next ?? ""}
                  </span>
                </div>
              ))}
            </section>
          )}
          {hasLook && (
            <section className="flex flex-col gap-4.5" data-testid="quiz-v2-review-done-look">
              <span className={cn(EYEBROW, "mb-1")}>Worth a closer look</span>
              <p className="m-0 text-lg leading-[1.6] text-text-dim">
                <strong className="font-semibold text-text">{closerLookConcept}.</strong> {closerLook}
              </p>
              {onQuizConcept && (
                <Raised
                  tone="accent"
                  fill="solid"
                  size="lg"
                  className="self-start"
                  onClick={onQuizConcept}
                  data-testid="quiz-v2-review-done-quiz"
                >
                  Quiz {closerLookConcept}
                  <Icon name="chevron-right" size={13} />
                </Raised>
              )}
            </section>
          )}
        </div>
      )}

      <footer
        className="flex flex-wrap justify-center gap-4 border-t border-border pt-6"
        data-testid="quiz-v2-review-done-footer"
      >
        {onBackToLauncher && (
          <Raised size="lg" onClick={onBackToLauncher} data-testid="quiz-v2-review-done-launcher">
            Back to quiz launcher
          </Raised>
        )}
        {onOpenStudyGuide && (
          <Raised size="lg" onClick={onOpenStudyGuide} data-testid="quiz-v2-review-done-guide">
            Open study guide
          </Raised>
        )}
        {onBackToHub && (
          <Raised tone="info" fill="solid" size="lg" onClick={onBackToHub} data-testid="quiz-v2-review-done-hub">
            Back to study hub
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </Raised>
        )}
      </footer>
    </div>
  );
}
