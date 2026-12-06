"use client";

/**
 * Practice from your files (spec §6.8; `Quiz Launcher 7.dc.html`'s `pe-*`).
 *
 * A student points at an exam, a homework set or a study guide they
 * already have, and the quiz writes NEW questions testing the same
 * skills. Three screens, in the order the handoff numbers them:
 *
 * - **8.1/8.2 Upload** — which files, from the library they already own;
 * - **8.3 Reading** — the agent reading them, which is slow and says so;
 * - **8.4 Blueprint** — what it found, with every row untickable.
 *
 * **It never hands back the original.** The twin tests the same skill
 * with new numbers and a new context, and the student's own question is
 * only ever shown back to them as a summary they can recognise the row
 * by. A paper they may not have had returned yet must not come out of
 * this feature with its answers attached.
 *
 * **Unticking is the point of the Blueprint screen.** A forty-question
 * final is not a quiz; a student picks the eight they got wrong. The
 * ticks are SENT rather than held here, because they untick on this
 * screen and generate on the next, and a reload between the two must not
 * put back what they just removed.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import type {
  QuizV2Blueprint,
  QuizV2SourceSet,
  QuizV2SourceSetKind,
} from "@/lib/quizV2/types";

import { Pill, Raised, quizStyles as s } from "../kit";

/** §6.8's three kinds, in the words the student picks them by. */
export const SOURCE_KINDS: { key: QuizV2SourceSetKind; label: string; hint: string }[] = [
  { key: "exam", label: "An exam", hint: "A midterm, a final, a practice paper" },
  { key: "homework", label: "Homework", hint: "A problem set you have done" },
  { key: "study_guide", label: "A study guide", hint: "A review sheet or an outline" },
];

export interface PracticeFile {
  id: string;
  title: string;
  /** "PDF · 4 pages", as the library already words it. */
  meta?: string;
}

/**
 * 8.1 / 8.2 — which files.
 *
 * Only documents the student already owns. A set built from a
 * classmate's shared upload would put that classmate's exam in front of
 * them, so the choice is made from their own library and the server
 * checks it again.
 */
export function PracticeFilesStep({
  files,
  chosen,
  kind,
  onToggle,
  onKind,
  onNext,
  busy = false,
}: {
  files: PracticeFile[];
  chosen: string[];
  kind: QuizV2SourceSetKind;
  onToggle: (id: string) => void;
  onKind: (kind: QuizV2SourceSetKind) => void;
  onNext: () => void;
  busy?: boolean;
}) {
  return (
    <div className="flex flex-col gap-6" data-testid="quiz-v2-practice-files">
      <div className="flex flex-col gap-1.5">
        <span className="text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
          Practice from your files
        </span>
        <h1 className="m-0 font-serif text-[32px] leading-tight font-medium tracking-[-0.02em]">
          Which paper do you want to practise?
        </h1>
        <p className="text-base text-text-muted">
          Pick something you already have. We write new questions on the same skills — not the
          same questions back.
        </p>
      </div>

      <div className="flex flex-wrap gap-3" role="radiogroup" aria-label="What kind of file">
        {SOURCE_KINDS.map((option) => (
          <button
            key={option.key}
            type="button"
            role="radio"
            aria-checked={kind === option.key}
            onClick={() => onKind(option.key)}
            data-testid={`quiz-v2-practice-kind-${option.key}`}
            className={cn(
              "flex min-w-56 flex-col items-start gap-0.5 rounded-xl border-[1.5px] px-4.5 py-3 text-left",
              s.raisedSm,
              kind === option.key
                ? cn("border-accent bg-accent-soft [--raise:var(--sap-300)]", s.lifted)
                : "border-border bg-bg-panel [--raise:var(--raise-neutral)]",
            )}
          >
            <span className="text-base font-bold">{option.label}</span>
            <span className="text-sm text-text-muted">{option.hint}</span>
          </button>
        ))}
      </div>

      {files.length === 0 ? (
        // 8.1's empty state. It names the way out rather than just
        // reporting the absence: a student with nothing in their library
        // cannot use this feature until they upload, and should be told
        // so here rather than discovering it.
        <p
          className="rounded-xl border-[1.5px] border-dashed border-border-strong bg-bg-subtle px-5 py-6 text-base text-text-muted"
          data-testid="quiz-v2-practice-empty"
        >
          Nothing in your library yet. Upload an exam or a problem set from Library, and it will
          show up here.
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5" data-testid="quiz-v2-practice-list">
          {files.map((file) => {
            const on = chosen.includes(file.id);
            return (
              <li key={file.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => onToggle(file.id)}
                  data-testid={`quiz-v2-practice-file-${file.id}`}
                  className={cn(
                    "flex w-full items-center gap-3.5 rounded-xl border-[1.5px] px-4.5 py-3.5 text-left",
                    s.raisedSm,
                    on
                      ? cn("border-accent bg-accent-soft [--raise:var(--sap-300)]", s.lifted)
                      : "border-border bg-bg-panel [--raise:var(--raise-neutral)]",
                  )}
                >
                  <Icon name="art-doc" size={18} />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="truncate text-base font-semibold">{file.title}</span>
                    {file.meta && <span className="text-sm text-text-muted">{file.meta}</span>}
                  </span>
                  {on && <Icon name="art-check" size={18} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex items-center gap-3">
        <Raised
          size="lg"
          tone="accent"
          fill="solid"
          aria-disabled={chosen.length === 0 || busy}
          className={cn(chosen.length === 0 && "opacity-60")}
          onClick={() => chosen.length > 0 && !busy && onNext()}
          data-testid="quiz-v2-practice-read"
        >
          {busy ? "Reading…" : "Read these files"}
        </Raised>
        {chosen.length > 0 && (
          <span className="text-md text-text-muted" data-testid="quiz-v2-practice-count">
            {chosen.length} {chosen.length === 1 ? "file" : "files"}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * 8.3 — reading the files.
 *
 * It takes a while, and the screen says what is happening rather than
 * spinning: the student handed over a paper and is entitled to know the
 * quiz is reading it rather than hanging.
 *
 * The "no answer key" line is the handoff's, verbatim. It answers the
 * question every student asks at this point, and the honest version —
 * that Sapling works the answers out and may be wrong — is what makes
 * the flag button on the next screen make sense.
 */
export function PracticeReadingStep({ fileCount }: { fileCount: number }) {
  return (
    <div
      className="flex flex-col items-center gap-5 py-16 text-center"
      role="status"
      aria-live="polite"
      data-testid="quiz-v2-practice-reading"
    >
      <span className={cn("size-10 rounded-full border-3 border-border border-t-accent", s.spin)} />
      <h1 className="m-0 font-serif text-2xl font-medium">
        Reading your {fileCount === 1 ? "file" : `${fileCount} files`}…
      </h1>
      <p className="max-w-140 text-base leading-relaxed text-text-muted">
        No answer key? Sapling works out the answers and shows its working, and you can flag
        anything that looks wrong.
      </p>
    </div>
  );
}

/** One blueprint row's label, without ever showing it as a question. */
function rowLabel(row: QuizV2Blueprint, typeName: (key: string) => string): string {
  return row.stem_summary || row.skill || typeName(row.type);
}

/**
 * 8.4 — the blueprint, with every row untickable.
 *
 * The rows are summaries of the student's OWN questions, which is what
 * makes them recognisable; what comes back is a twin of each, which is
 * what makes it practice. The screen says so, because a student who
 * expects their paper back and gets different numbers would think it
 * had misread them.
 */
export function PracticeBlueprintStep({
  set,
  excluded,
  typeName,
  onToggle,
  onStart,
  onBack,
  busy = false,
}: {
  set: QuizV2SourceSet;
  excluded: string[];
  typeName: (key: string) => string;
  onToggle: (id: string) => void;
  onStart: () => void;
  onBack: () => void;
  busy?: boolean;
}) {
  const kept = set.questions.filter((q) => !excluded.includes(q.id));
  return (
    <div className="flex flex-col gap-6" data-testid="quiz-v2-practice-blueprint">
      <div className="flex flex-col gap-1.5">
        <span className="text-2xs font-medium tracking-[0.14em] text-text-muted uppercase">
          What we found
        </span>
        <h1 className="m-0 font-serif text-[32px] leading-tight font-medium tracking-[-0.02em]">
          {set.questions.length} {set.questions.length === 1 ? "question" : "questions"} on your
          paper
        </h1>
        <p className="text-base text-text-muted">
          You get a <strong className="font-semibold text-text">twin</strong> of each one you
          keep — same skill, different numbers and context. Untick anything you do not want to
          practise.
        </p>
      </div>

      {set.questions.length === 0 ? (
        <p
          className="rounded-xl border-[1.5px] border-dashed border-border-strong bg-bg-subtle px-5 py-6 text-base text-text-muted"
          data-testid="quiz-v2-practice-none"
        >
          We could not read any questions off that. A scan of handwriting or a page of only
          diagrams is usually the reason — try a different file.
        </p>
      ) : (
        <ul className="flex flex-col gap-2.5" data-testid="quiz-v2-practice-rows">
          {set.questions.map((row) => {
            const on = !excluded.includes(row.id);
            return (
              <li key={row.id}>
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={on}
                  onClick={() => onToggle(row.id)}
                  data-testid={`quiz-v2-practice-row-${row.id}`}
                  className={cn(
                    "flex w-full items-start gap-3.5 rounded-xl border-[1.5px] px-4.5 py-3.5 text-left",
                    s.raisedSm,
                    on
                      ? "border-accent bg-accent-soft [--raise:var(--sap-300)]"
                      : "border-border bg-bg-panel opacity-60 [--raise:var(--raise-neutral)]",
                  )}
                >
                  <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-sm border border-border bg-bg text-xs font-semibold text-text-dim">
                    {row.position + 1}
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="text-base leading-snug">{rowLabel(row, typeName)}</span>
                    <span className="flex flex-wrap items-center gap-2">
                      <Pill tone={on ? "accent" : "neutral"} className="h-7 text-sm">
                        {typeName(row.type)}
                      </Pill>
                      {typeof row.points === "number" && row.points > 0 && (
                        <span className="text-sm text-text-muted">
                          {row.points} {row.points === 1 ? "point" : "points"}
                        </span>
                      )}
                    </span>
                  </span>
                  {on && <Icon name="art-check" size={18} />}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <Raised size="lg" onClick={onBack} data-testid="quiz-v2-practice-back">
          Pick other files
        </Raised>
        <Raised
          size="lg"
          tone="accent"
          fill="solid"
          aria-disabled={kept.length === 0 || busy}
          className={cn(kept.length === 0 && "opacity-60")}
          onClick={() => kept.length > 0 && !busy && onStart()}
          data-testid="quiz-v2-practice-start"
        >
          {busy ? "Building…" : `Practise ${kept.length} ${kept.length === 1 ? "twin" : "twins"}`}
        </Raised>
      </div>
    </div>
  );
}
