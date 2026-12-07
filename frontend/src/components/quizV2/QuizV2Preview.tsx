"use client";

/**
 * The session preview (Phase 3 step 13; spec §9.1, §10.3).
 *
 * The confirm screen between a built quiz and the first question
 * (`Quiz Session.dc.html`, 13.1). It exists because "Start quiz" is the
 * last cheap moment in the flow: once the first question is on screen the
 * student is being measured, and a quiz that turns out to be the wrong
 * length or about the wrong concepts has already cost them the attempt.
 *
 * **Everything here is counted, not estimated.** The session and its plan
 * exist by the time this renders, though its questions may still be being
 * written (handoff §10.3): the type mix is the plan's own slots and the
 * time is the session's `budget_ms`, the sum of what was planned. Setup's
 * "about 22 min" is a forecast made before planning; this number is the
 * plan itself, and the two are allowed to differ.
 *
 * **The stopwatch is decided HERE, not at Setup.** `POST /start` takes
 * `stopwatch_on`, which is the seam that lets the hub's "Start quiz" path
 * skip Setup entirely and still answer the one question a timed quiz has to
 * ask first (§9.1: the switch is shown on the Up next path).
 *
 * The handoff draws an icon beside each type count. Ours do not have icons —
 * there are twenty-six types and the simulation only ever drew five — so
 * the count carries the weight instead, which is the part a student reads.
 */

import React from "react";

import { Switch } from "@/components/ui/Switch";
import { cn } from "@/lib/cn";
import { quizStyles as q } from "./kit";
import { META_ICONS, typeIconPath } from "./typeIcons";
import type {
  QuizV2Session,
  QuizV2SessionConcept,
  QuizV2TypeInfo,
} from "@/lib/quizV2/types";

export interface TypeCount {
  key: string;
  name: string;
  n: number;
}

/**
 * The served items by type, commonest first.
 *
 * Ties keep the order the quiz asks them in, so a mix that is 2/2/2 reads
 * the same way twice rather than shuffling between renders.
 */
export function typeMix(
  items: readonly { type: string }[],
  types: readonly QuizV2TypeInfo[] = [],
): TypeCount[] {
  const names = new Map(types.map((t) => [t.key as string, t.name]));
  const out: TypeCount[] = [];
  for (const item of items) {
    const found = out.find((t) => t.key === item.type);
    if (found) found.n += 1;
    else out.push({ key: item.type, name: names.get(item.type) ?? item.type, n: 1 });
  }
  return out.sort((a, b) => b.n - a.n);
}

/**
 * The recommended minutes, from the session's own budget.
 *
 * Floored at one: a four-question quiz whose budget is forty seconds is not
 * a "0 min" quiz, and that is what a plain round would print.
 */
export function recommendedMinutes(budgetMs: number): number {
  return Math.max(1, Math.round(budgetMs / 60000));
}

/**
 * What to call this quiz.
 *
 * The concepts name it, because that is what the student chose and what the
 * questions are about. Two are listed; past that the count says the rest,
 * since a header that wraps to three lines has stopped being a header.
 */
export function previewTitle(concepts: readonly QuizV2SessionConcept[]): string {
  const named = concepts.map((c) => c.name).filter((n) => n.trim());
  if (named.length === 0) return "Your quiz";
  if (named.length <= 2) return named.join(" · ");
  return `${named[0]} · ${named[1]} +${named.length - 2} more`;
}

function Eyebrow({ children }: { children: React.ReactNode }) {
  return (
    <span className="text-2xs font-medium uppercase tracking-[0.14em] text-text-muted">
      {children}
    </span>
  );
}

export interface QuizV2PreviewProps {
  session: QuizV2Session;
  /** What the quiz is made of: its questions, or — while they are still
   *  being written — the plan's slots. Only the type of each is read. */
  items: readonly { type: string }[];
  concepts?: QuizV2SessionConcept[];
  /** `GET /config`'s type list, for the names. Absent → the raw keys. */
  types?: QuizV2TypeInfo[];
  /** "Standard" / "Quick" / "Deep", from `GET /config`'s lengths. */
  lengthName?: string;
  /** The course this belongs to, when the caller knows it. Left out rather
   *  than guessed: a wrong course code above a quiz title is worse than
   *  none. */
  courseLabel?: string;
  stopwatchOn: boolean;
  onStopwatchChange: (on: boolean) => void;
  onStart: () => void;
  starting?: boolean;
  backLabel?: string;
  onBack?: () => void;
}


/**
 * A question type's glyph, in the soft square the reference draws it in.
 *
 * The paths are the handoff's own (`typeIcons`). They were never brought
 * across, so every tile grid in the product rendered as bare numbers.
 */
/** One 18px meta glyph, at the reference's stroke weight. */
function MetaGlyph({ d }: { d: string }) {
  return (
    <svg
      aria-hidden="true"
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="shrink-0"
    >
      <path d={d} />
    </svg>
  );
}

function TypeGlyph({ type }: { type: string }) {
  return (
    <span
      aria-hidden="true"
      // 40x40, 12px radius, `--sap-100` — the reference's own numbers,
      // read off the rendered frame rather than guessed.
      className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-sap-100 text-text"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d={typeIconPath(type)} />
      </svg>
    </span>
  );
}

/** §8's bands as the graph and the hub already colour them, so one concept
 *  is the same colour everywhere a student meets it. */
function masteryColour(mastery: number): string {
  if (mastery >= 0.8) return "var(--state-mastery)";
  if (mastery >= 0.4) return "var(--state-progress)";
  if (mastery > 0) return "var(--state-struggle)";
  return "var(--state-neutral)";
}

export function QuizV2Preview({
  session,
  items,
  concepts = [],
  types = [],
  lengthName,
  courseLabel,
  stopwatchOn,
  onStopwatchChange,
  onStart,
  starting = false,
  backLabel,
  onBack,
}: QuizV2PreviewProps) {
  const mix = typeMix(items, types);
  const minutes = recommendedMinutes(session.budget_ms ?? 0);
  const title = previewTitle(concepts);
  const notes = session.plan?.notes ?? [];

  return (
    <div className={cn("flex flex-col gap-7 py-10", q.column)} data-testid="quiz-v2-session-preview">
      {onBack && (
        <header className="flex items-center">
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel ? `Back to ${backLabel}` : "Back"}
            className="rounded-xs px-1.5 text-md text-text-muted hover:bg-bg-subtle"
            data-testid="quiz-v2-preview-back"
          >
            ×
          </button>
        </header>
      )}

      <div className="flex flex-col gap-1.5">
        {courseLabel && <span className="text-md text-text-muted">{courseLabel}</span>}
        <h1
          // Aleo 44/500 with -0.88px tracking, as the frame renders it.
          className="font-serif text-[44px] leading-[1.1] font-medium tracking-[-0.88px] text-text"
          data-testid="quiz-v2-preview-title"
        >
          {title}
        </h1>
        {/* Three facts, each with its own glyph, as the reference has them —
            not one run-on sentence of middots. The switch below is the only
            thing that changes the last one, so the line always says what the
            student is actually about to get. */}
        <p
          className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-lg font-semibold text-text-dim"
          data-testid="quiz-v2-preview-meta"
        >
          {lengthName && (
            <span className="flex items-center gap-1.5">
              <MetaGlyph d={META_ICONS.length} />
              {lengthName}
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <MetaGlyph d={META_ICONS.count} />
            {items.length} question{items.length === 1 ? "" : "s"}
          </span>
          <span className="flex items-center gap-1.5">
            <MetaGlyph d={META_ICONS.time} />
            {stopwatchOn ? `${minutes} min recommended` : "Untimed"}
          </span>
        </p>
      </div>

      {mix.length > 0 && (
        <section className="flex flex-col gap-2.5">
          <Eyebrow>Question types</Eyebrow>
          {/* A labelled TILE per type, as the reference draws it: the glyph
              in a soft square, the count beside it, the name under both.
              Without the glyph this was a row of bare numbers, which reads
              as a statistic rather than as "here is what you are about to
              be asked". */}
          {/* `repeat(auto-fill, 81px)` with 14px/10px gaps: the reference
              lays the tiles on a 10-column grid of 81px, which is exactly
              the 900px its content column measures. Auto-fill rather than a
              hard 10 so a narrow window reflows instead of clipping. */}
          <ul
            className="grid grid-cols-[repeat(auto-fill,81px)] gap-x-2.5 gap-y-3.5"
            data-testid="quiz-v2-preview-types"
          >
            {mix.map((t) => (
              <li
                key={t.key}
                className="flex w-[81px] flex-col gap-2"
                data-testid={`quiz-v2-preview-type-${t.key}`}
              >
                <span className="flex items-center gap-2">
                  <TypeGlyph type={t.key} />
                  <span className="font-serif text-[26px] leading-none font-semibold text-text">
                    {t.n}
                  </span>
                </span>
                <span className="text-sm leading-tight text-text-dim">{t.name}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {notes.length > 0 && (
        <section
          className="flex flex-col gap-1 rounded-sm border border-border bg-bg-subtle p-3"
          data-testid="quiz-v2-preview-notes"
        >
          {/* §16.4: a type the student chose that the material could not
              support was swapped for another one they chose. Saying so here
              is the difference between a quiz that ignored them and a quiz
              that could not do what they asked. */}
          {notes.map((note) => (
            <span key={note} className="text-md text-text-dim">
              {note}
            </span>
          ))}
        </section>
      )}

      {concepts.length > 0 && (
        <section className="flex flex-col gap-1">
          <Eyebrow>Focus concepts</Eyebrow>
          <ul data-testid="quiz-v2-preview-concepts">
            {concepts.map((c) => (
              <li
                key={c.concept_id}
                className="flex items-center gap-3 border-b border-border py-2.5"
                data-testid={`quiz-v2-preview-concept-${c.concept_id}`}
              >
                {/* The mastery band as a dot, as the reference has it: the
                    colour is the same one the graph and the hub use, so a
                    student reads "where am I on this" without the number. */}
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ background: masteryColour(c.mastery) }}
                />
                <span className="text-base font-medium text-text">{c.name}</span>
                <span className="ml-auto text-md tabular-nums text-text-muted">
                  {Math.round(c.mastery * 100)}% mastery
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div className="flex items-center gap-3">
          <Switch
            checked={stopwatchOn}
            onChange={onStopwatchChange}
            label="Stopwatch"
            testid="quiz-v2-preview-stopwatch"
          />
          <span className="flex flex-col">
            <span className="text-base font-medium text-text">Stopwatch</span>
            <span className="text-md text-text-dim" data-testid="quiz-v2-preview-stopwatch-note">
              {stopwatchOn
                ? `Time your questions. About ${minutes} min recommended, but you can go over.`
                : "Off. Your time won't be tracked."}
            </span>
          </span>
        </div>
        <button
          type="button"
          onClick={onStart}
          disabled={starting}
          className={cn(
            // 56px tall, 14px radius, 17px/700, 40px of side padding —
            // the reference's own numbers.
            "h-14 rounded-[14px] bg-accent px-10 text-[17px] font-bold text-accent-fg",
            "[--raise:var(--raise-accent)] disabled:bg-bg-subtle disabled:text-ink-400",
            q.raised,
          )}
          data-testid="quiz-v2-preview-start"
        >
          {starting ? "Starting…" : "Start session"}
        </button>
      </div>
    </div>
  );
}
