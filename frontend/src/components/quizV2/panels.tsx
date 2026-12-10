"use client";

/**
 * The three surfaces that sit OVER a quiz v2 question: the shortcut card,
 * the study-guide drawer and "Why this question?". (The leave dialog is
 * `QuizV2States`': it belongs with the session's other whole-screen states.
 * A one-line explanation, such as why a dark key refused, is the app's own
 * toast, `useToast()`.)
 *
 * They share one rule that is easy to break separately: **none of them may
 * move the question.** A student mid-answer who opens the study guide or
 * the shortcuts should find their work exactly where they left it, so each
 * floats above the page rather than taking space in it, and each closes
 * back to what opened it.
 *
 * The drawer is a `Sheet` and the shortcut card a `Popover`, rather than
 * hand-built overlays (frontend/CLAUDE.md), so the portal, the placement,
 * scroll lock, focus trap, Escape and focus restore are the app's one
 * implementation of each. The shortcut card is deliberately NOT modal: a
 * student opens the shortcuts in order to use one.
 */

import React from "react";

import { Chip } from "@/components/ui/Chip";
import { PopoverContent } from "@/components/ui/Popover";
import { Sheet } from "@/components/ui/Sheet";
import { Z } from "@/lib/designTokens";

import { Keycap } from "./kit";

/**
 * What the keys do.
 *
 * Shown rather than only documented — but every one of these has a mouse
 * path too, so the card is a convenience and never the manual.
 */
export const QUIZ_SHORTCUTS: { what: string; key: string }[] = [
  { what: "Check", key: "Enter" },
  { what: "Hint", key: "H" },
  { what: "How sure", key: "1 / 2 / 3" },
  { what: "Study guide", key: "G" },
  { what: "Close drawer or panel", key: "Esc" },
];

/**
 * The key card: the house `Popover`'s card, hung under the top bar's
 * keyboard button.
 *
 * It is the CONTENT of a popover, so it is rendered inside a `<Popover>`
 * that also holds its trigger (`SessionLayout`'s `ShortcutsButton`).
 *
 * Three of the popover's defaults are turned off, because this card is
 * read while the student goes on answering: it takes no focus when it
 * opens and gives none back when it shuts (their place in the question is
 * theirs), and a press on the question does not dismiss it. It closes from
 * its button, from `?`, and from Escape.
 */
export function ShortcutsPanel({ onClose }: { onClose: () => void }) {
  return (
    <PopoverContent
      label="Keyboard shortcuts"
      side="bottom"
      align="end"
      width="w-70"
      // Over the question, under the leave dialog and the drawer: a house
      // popover's own layer is above both.
      className="z-150 gap-1.5"
      data-testid="quiz-v2-shortcuts"
      onOpenAutoFocus={(event) => event.preventDefault()}
      onCloseAutoFocus={(event) => event.preventDefault()}
      onInteractOutside={(event) => event.preventDefault()}
      onEscapeKeyDown={(event) => {
        // Ours to close: the popover's own dismissal would report "closed"
        // to a handler that toggles.
        event.preventDefault();
        onClose();
      }}
    >
      <span className="label-micro">Keyboard shortcuts</span>
      <dl className="m-0 flex flex-col">
        {QUIZ_SHORTCUTS.map((row) => (
          <div
            key={row.key}
            className="flex items-center justify-between gap-3 border-b border-border py-1.5 text-md last:border-b-0"
          >
            <dt>{row.what}</dt>
            <dd className="m-0">
              <Keycap>{row.key}</Keycap>
            </dd>
          </div>
        ))}
      </dl>
    </PopoverContent>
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
    // A modal, like the leave dialog: over the shortcut card and the how-to
    // popover, which stay open while the student works.
    <Sheet open onClose={onClose} title={concept} zIndex={Z.modal} testid="quiz-v2-guide">
      <div className="body-serif flex flex-col gap-4 text-lg">
        <span className="label-micro">Study guide</span>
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
              <h3 className="text-2xl leading-tight font-semibold">{section.title}</h3>
            </div>
            {section.paragraphs.map((paragraph, i) => (
              <GuideParagraph key={i} text={paragraph} highlight={section.highlight} />
            ))}
            {section.source && (
              <Chip className="self-start">{section.source}</Chip>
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

/** The tone of a one-line explanation; `QuizV2Session` maps it onto the
 *  app's toast (`lib/quizV2/refusals` names the tone per refusal). */
export type ToastTone = "info" | "warn" | "ok";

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
  source,
}: {
  concept?: string | null;
  /** The item's own `generation_meta.why`, in the server's order. */
  reasons: string[];
  /** The passage it was built from, when there is one. */
  excerpt?: string | null;
  /** Where the question came from ("Lecture 7, p. 3"), named once, here. */
  source?: string | null;
}) {
  return (
    // A part of what "Why?" opens, not a popover of its own: one "Why?" on
    // the marked answer is enough. The concept is not named again here: the
    // chip above the question already says it.
    <div className="flex flex-col gap-2.5" data-testid="quiz-v2-why-this">
      <span className="label-micro">Why this question?</span>
      {reasons.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-1.5 p-0" data-testid="quiz-v2-why-this-reasons">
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
        <p className="m-0 text-md text-text-muted" data-testid="quiz-v2-why-this-plain">
          It was next in this session&apos;s plan for {concept || "this concept"}.
        </p>
      )}
      {excerpt && (
        <blockquote
          className="body-serif m-0 rounded-md bg-bg-subtle px-3 py-2 text-md text-text"
          data-testid="quiz-v2-why-this-excerpt"
        >
          {excerpt}
        </blockquote>
      )}
      {source && (
        <Chip className="self-start" data-testid="quiz-v2-source">
          {source}
        </Chip>
      )}
    </div>
  );
}
