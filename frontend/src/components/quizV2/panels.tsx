"use client";

/**
 * The four surfaces that sit OVER a quiz v2 question
 * (`Quiz Simulation.dc.html`): the shortcut card, the study-guide drawer,
 * the toast and "Why this question?". (The leave dialog is
 * `QuizV2States`' — it belongs with the session's other whole-screen
 * states.)
 *
 * They are together because they share one rule that is easy to break
 * separately: **none of them may move the question.** A student mid-answer
 * who opens the study guide, is told a hint rule, or mis-clicks the ×
 * should find their work exactly where they left it — so every one of
 * these floats above the page rather than taking space in it, and every
 * one closes back to what opened it.
 *
 * The drawer is a `Sheet` rather than a hand-built overlay
 * (frontend/CLAUDE.md), so the portal, scroll lock, focus trap, Escape and
 * focus restore are the app's one implementation of each. The shortcut
 * card and the toast are deliberately NOT modal: a student opens the
 * shortcuts in order to use one, and a toast that trapped focus would be
 * a bug rather than a notice.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { Sheet } from "@/components/ui/Sheet";
import { cn } from "@/lib/cn";

import { quizStyles as s } from "./kit";

/**
 * What the keys do (the simulation's `keys`, verbatim).
 *
 * Shown rather than only documented — but every one of these has a mouse
 * path too, so the card is a convenience and never the manual.
 */
export const QUIZ_SHORTCUTS: { what: string; key: string }[] = [
  { what: "Check", key: "Enter" },
  { what: "Hint", key: "H" },
  { what: "Wager options", key: "1 / 2 / 3" },
  { what: "Study guide", key: "G" },
  { what: "Close drawer or panel", key: "Esc" },
];

export function ShortcutsPanel({ onClose }: { onClose: () => void }) {
  return (
    <div
      role="dialog"
      aria-label="Keyboard shortcuts"
      data-testid="quiz-v2-shortcuts"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className={cn(
        "absolute right-10 top-16 z-10 w-70 rounded-lg border border-border bg-bg-panel p-4 shadow-lg",
        s.dialog,
      )}
    >
      <span className="text-2xs font-medium uppercase tracking-[0.14em] text-text-muted">
        Keyboard shortcuts
      </span>
      <dl className="mt-1.5 flex flex-col">
        {QUIZ_SHORTCUTS.map((row) => (
          <div
            key={row.key}
            className="flex items-center justify-between gap-3 border-b border-border py-1.5 text-md last:border-b-0"
          >
            <dt>{row.what}</dt>
            <dd>
              <kbd className="inline-grid h-6 min-w-7 place-items-center rounded-sm border border-b-2 border-border bg-bg-subtle px-1.5 text-xs whitespace-nowrap text-text">
                {row.key}
              </kbd>
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

export interface StudyGuideSection {
  /** "Section 2 of 9" — where this sits in the guide the student owns. */
  position?: string | null;
  title: string;
  /** Paragraphs, already plain text. The drawer reads; it does not edit. */
  paragraphs: string[];
  /** The sentence this question was drawn from, marked inside the prose. */
  highlight?: string | null;
  source?: string | null;
}

/**
 * The concept's own study guide, alongside the question (§9.2, `G`).
 *
 * A drawer rather than a page: leaving the question to read about it and
 * coming back is exactly the behaviour the quiz is meant to replace, and a
 * half-typed answer has to survive the look-up. The sentence the question
 * came from is marked, because "it is in here somewhere" is not help.
 *
 * It is not an answer key — it is the same material the student could open
 * in another tab. Withholding it would only teach them to keep that tab
 * open, which is the thing that breaks their attention.
 */
export function StudyGuideDrawer({
  concept,
  section,
  loading = false,
  onClose,
}: {
  concept: string;
  section: StudyGuideSection | null;
  loading?: boolean;
  onClose: () => void;
}) {
  return (
    <Sheet open onClose={onClose} title={concept} width={420} testid="quiz-v2-guide">
      <div className="flex flex-col gap-4 font-serif text-lg leading-[1.65]">
        <span className="font-sans text-2xs font-medium uppercase tracking-[0.14em] text-text-muted">
          Study guide
        </span>
        {loading && (
          <p className="font-sans text-md text-text-muted" data-testid="quiz-v2-guide-loading">
            Finding this in your guide…
          </p>
        )}
        {!loading && !section && (
          // Said plainly rather than left blank: an empty drawer reads as
          // a guide that failed to load, and this concept simply has none.
          <p className="font-sans text-md text-text-muted" data-testid="quiz-v2-guide-empty">
            There is no study guide for {concept} yet. Everything you need to answer is in the
            question.
          </p>
        )}
        {section && (
          <>
            <div className="flex items-baseline gap-3">
              {section.position && (
                <span className="font-sans text-sm text-text-muted">{section.position}</span>
              )}
              <h3 className="text-[22px] leading-tight font-semibold">{section.title}</h3>
            </div>
            {section.paragraphs.map((paragraph, i) => (
              <GuideParagraph key={i} text={paragraph} highlight={section.highlight} />
            ))}
            {section.source && (
              <span className="self-start rounded-sm bg-bg-subtle px-2 py-0.5 font-sans text-xs leading-relaxed text-text">
                {section.source}
              </span>
            )}
          </>
        )}
      </div>
    </Sheet>
  );
}

/** One paragraph, with the question's own sentence marked inside it. */
function GuideParagraph({ text, highlight }: { text: string; highlight?: string | null }) {
  const at = highlight ? text.indexOf(highlight) : -1;
  if (at < 0 || !highlight) return <p>{text}</p>;
  return (
    <p>
      {text.slice(0, at)}
      <mark
        className="rounded-xs bg-sap-100 px-0.5 py-0.5 text-text"
        data-testid="quiz-v2-guide-mark"
      >
        {highlight}
      </mark>
      {text.slice(at + highlight.length)}
    </p>
  );
}

export type ToastTone = "info" | "warn" | "ok";

export interface QuizToastProps {
  tone?: ToastTone;
  title?: string;
  text: string;
  onClose: () => void;
}

const TOAST_ICON: Record<ToastTone, { name: string; className: string }> = {
  // Design handoff §5.2: info toasts carry a bulb, not a generic info glyph.
  info: { name: "art-bulb", className: "bg-info-soft text-info" },
  warn: { name: "art-alert", className: "bg-warn-soft text-warn" },
  ok: { name: "art-check", className: "bg-sap-100 text-accent" },
};

/**
 * One line of explanation, over the header (`qs-note`).
 *
 * Every toast in this quiz exists because a control did not do what the
 * student asked: Skip was dark, Check was dark, a wager was required.
 * Saying why, where they are already looking, is the difference between a
 * rule and a broken button — so these are never congratulations, and never
 * something the student has to read in order to carry on.
 *
 * `role="status"` with `aria-live="polite"`: it waits its turn rather than
 * interrupting what the screen reader is saying about the question.
 */
export function QuizToast({ tone = "info", title, text, onClose }: QuizToastProps) {
  const icon = TOAST_ICON[tone];
  return (
    <div
      role="status"
      aria-live="polite"
      data-testid="quiz-v2-toast"
      className={cn(
        "absolute top-22 left-1/2 z-40 flex w-max max-w-140 min-w-90 -translate-x-1/2 items-start gap-3",
        "rounded-lg border border-border bg-bg-panel py-2.5 pr-2.5 pl-3 shadow-md",
        s.note,
      )}
    >
      <span className={cn("grid size-7 shrink-0 place-items-center rounded-full", icon.className)}>
        <Icon name={icon.name} size={14} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-px pt-1">
        {title && <strong className="text-base leading-snug font-semibold">{title}</strong>}
        <span className="text-md leading-normal text-text">{text}</span>
      </span>
      <button
        type="button"
        onClick={onClose}
        aria-label="Dismiss"
        className="grid size-7 shrink-0 place-items-center rounded-sm text-text-muted hover:bg-bg-subtle"
        data-testid="quiz-v2-toast-close"
      >
        <Icon name="x" size={10} />
      </button>
    </div>
  );
}

/**
 * "Why this question?" (§16.5), on the feedback card.
 *
 * A student who has just been marked wrong is entitled to ask why the
 * quiz asked THIS. Without an answer, a question about last month's
 * material reads as the quiz being broken or arbitrary — and a student
 * who believes the selection is arbitrary stops treating the result as
 * information about themselves.
 *
 * The reasons are the SERVER's, decided when the item was planned and
 * stored on it, not recomputed now: a student who has improved since
 * should see why it was chosen, not why it would be chosen today.
 *
 * It opens on the feedback card and never before it. Shown beside an
 * unanswered question, "it's on your next exam" is a hint about what
 * matters and "you've missed this before" is a hint about the answer.
 */
export function WhyThisQuestion({
  concept,
  reasons,
  excerpt,
  onClose,
}: {
  concept?: string | null;
  /** The item's own `generation_meta.why`, in the server's order. */
  reasons: string[];
  /** The passage it was built from, when there is one. */
  excerpt?: string | null;
  onClose: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-label="Why this question?"
      data-testid="quiz-v2-why-this"
      onKeyDown={(event) => {
        if (event.key === "Escape") onClose();
      }}
      className={cn(
        "absolute right-0 bottom-full z-20 mb-3 flex w-88 flex-col gap-2.5 rounded-xl border border-border bg-bg-panel p-4 shadow-lg",
        s.up,
      )}
    >
      <div className="flex items-center gap-2">
        <span className="flex-1 text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
          Why this question?
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid size-7 place-items-center rounded-sm text-text-dim hover:bg-bg-subtle"
          data-testid="quiz-v2-why-this-close"
        >
          <Icon name="x" size={11} />
        </button>
      </div>
      {concept && <span className="text-lg font-semibold">{concept}</span>}
      {reasons.length > 0 ? (
        <ul className="flex flex-col gap-1.5" data-testid="quiz-v2-why-this-reasons">
          {reasons.map((reason) => (
            <li key={reason} className="flex items-start gap-2 text-md leading-normal text-text">
              <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-accent" />
              {reason}
            </li>
          ))}
        </ul>
      ) : (
        // Honest rather than invented: this concept was simply next in the
        // session's plan, and saying so beats a reason that is not true.
        <p className="text-md text-text-muted" data-testid="quiz-v2-why-this-plain">
          It was next in this session&apos;s plan for {concept || "this concept"}.
        </p>
      )}
      {excerpt && (
        <blockquote
          className="rounded-md bg-bg-subtle px-3 py-2 font-serif text-md leading-relaxed text-text"
          data-testid="quiz-v2-why-this-excerpt"
        >
          {excerpt}
        </blockquote>
      )}
    </div>
  );
}
