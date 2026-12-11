"use client";

/**
 * Start a quiz: what it is on, its style, how long it is, and one button.
 * It is the Quizzes page's setup dialog (`list/SetupDialog.tsx`, opened by
 * the green block's Adjust), and edits the plan that block proposes.
 *
 * Every choice is on the card as tiles, never behind a dropdown or a
 * switch: what it is on and its length share the top line, the style runs
 * across the card under them. Picking concepts by hand and copying an
 * exam's format are the Advanced panel's, each with its own button, so the
 * panel opens on the one the student asked for.
 */

import React from "react";

import { cn } from "@/lib/cn";
import type { QuizV2Preset } from "@/lib/quizV2/types";

import { Raised } from "../kit";
import { ChoiceTiles, styleTiles, subjectIcon, type ChoiceTile } from "./ChoiceTiles";
import { Field } from "./Field";
import { HomeButton, HomeCard, NOTE_PLACE } from "./homeKit";
import type { SubjectOption } from "./launcherModel";

export interface StartCardProps {
  options: SubjectOption[];
  /** The chosen option's key. */
  subject: string;
  onSubject: (key: string) => void;
  presets: QuizV2Preset[];
  preset: string;
  onPreset: (key: string) => void;
  lengths: ChoiceTile[];
  length: string;
  onLength: (key: string) => void;
  /** "9 concepts · about 16 min". */
  summary: string;
  /** Why Start cannot be pressed, when it cannot. */
  blocked?: string | null;
  /** A quiz is being opened, from this card or another. */
  busy: boolean;
  /** This card's own Start is the one in flight. */
  starting: boolean;
  onStart: () => void;
  /** Open the Advanced panel on picking concepts by hand. */
  onPick: () => void;
  /** Open the Advanced panel on copying an exam's format. */
  onCopy: () => void;
  className?: string;
  /** Straight on the dialog (the Study page's Adjust): no box, and "Start a
   *  quiz" for assistive tech only, as the dialog's own title says what it is. */
  plain?: boolean;
}

export function StartCard(props: StartCardProps) {
  const subjectId = React.useId();
  const styleId = React.useId();
  const lengthId = React.useId();
  const subjects = props.options.map((o) => ({ key: o.key, label: o.label, sub: o.sub, icon: subjectIcon(o.key) }));
  return (
    <HomeCard title="Start a quiz" hideTitle={props.plain} bare={props.plain} className={props.className} bodyClassName="gap-5" testid="quiz-v2-setup-card">
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_--spacing(64)]">
        <Field label="Studying for" labelId={subjectId}>
          <ChoiceTiles
            options={subjects}
            value={props.subject}
            onChange={props.onSubject}
            labelledBy={subjectId}
            testid="quiz-v2-subject"
            // Plain, the field is wider by the box's inset: a wider tile keeps
            // it at two columns, each line whole ("Weakest concepts first").
            className={props.plain ? "grid-cols-[repeat(auto-fit,minmax(--spacing(56),1fr))]" : undefined}
          />
        </Field>
        <Field label="Length" labelId={lengthId}>
          <ChoiceTiles
            options={props.lengths}
            value={props.length}
            onChange={props.onLength}
            labelledBy={lengthId}
            testid="quiz-v2-length"
            optionTestid={(key) => `quiz-v2-length-${key}`}
            layout="compact"
            className="h-full"
          />
        </Field>
      </div>
      <Field label="Style" labelId={styleId}>
        <ChoiceTiles
          options={styleTiles(props.presets)}
          value={props.preset}
          onChange={props.onPreset}
          labelledBy={styleId}
          testid="quiz-v2-style"
        />
      </Field>
      {/* What the quiz will be (or why there is none), then the buttons,
          the primary last. The note sits beside the buttons while it fits
          there, and on its own line above them when it does not. */}
      <div className="mt-auto flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
        {props.blocked ? (
          // A disabled button with no reason reads as a broken page.
          <span className={cn(NOTE_PLACE, "text-sm text-text-muted")} data-testid="quiz-v2-setup-why">
            {props.blocked}
          </span>
        ) : (
          <span className={cn(NOTE_PLACE, "text-md text-text-dim")} data-testid="quiz-v2-setup-summary">
            {props.summary}
          </span>
        )}
        <HomeButton variant="ghost" onClick={props.onCopy} disabled={props.busy} data-testid="quiz-v2-twin-open">
          Copy an exam
        </HomeButton>
        <HomeButton onClick={props.onPick} disabled={props.busy} data-testid="quiz-v2-advanced-open">
          Pick concepts
        </HomeButton>
        <Raised
          tone="accent"
          fill="solid"
          size="lg"
          className="h-10"
          onClick={props.onStart}
          disabled={Boolean(props.blocked) || props.busy}
          data-testid="quiz-v2-setup-start"
        >
          {props.starting ? "Starting…" : "Start quiz"}
        </Raised>
      </div>
    </HomeCard>
  );
}
