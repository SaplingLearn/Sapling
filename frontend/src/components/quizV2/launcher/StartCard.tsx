"use client";

/**
 * Start a quiz: what it is on, its style, how long it is, and one button.
 *
 * Style is the question mix (the config's presets). Picking question types
 * one by one, concepts by hand, or files is the Advanced panel's, behind
 * More options.
 */

import React from "react";

import { CustomSelect } from "@/components/CustomSelect";
import { Button } from "@/components/ui/Button";
import { Toggle } from "@/components/ui/Toggle";
import { cn } from "@/lib/cn";
import type { QuizV2Preset } from "@/lib/quizV2/types";

import { Raised } from "../kit";
import { Field } from "./Field";
import type { SubjectOption } from "./launcherModel";

const FULL_WIDTH = { display: "block" } as const;

export interface StartCardProps {
  options: SubjectOption[];
  /** The chosen option's key. */
  subject: string;
  onSubject: (key: string) => void;
  presets: QuizV2Preset[];
  preset: string;
  onPreset: (key: string) => void;
  lengths: { value: string; label: string }[];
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
  onAdvanced: () => void;
  className?: string;
}

export function StartCard(props: StartCardProps) {
  const headingId = React.useId();
  const lengthId = React.useId();
  const chosen = props.options.find((o) => o.key === props.subject) ?? props.options[0];
  return (
    <section
      aria-labelledby={headingId}
      className={cn("card flex min-w-0 flex-col gap-3 px-5 py-4.5", props.className)}
      data-testid="quiz-v2-start-card"
    >
      <h2 id={headingId} className="h-serif m-0 text-2xl text-text">
        Start a quiz
      </h2>
      <Field label="Studying for">
        <CustomSelect
          value={chosen?.key ?? ""}
          options={props.options.map((o) => ({
            value: o.key,
            label: o.label,
            description: o.sub,
            testId: `quiz-v2-subject-option-${o.key}`,
          }))}
          onChange={props.onSubject}
          ariaLabel="Studying for"
          style={FULL_WIDTH}
          testId="quiz-v2-subject"
        />
      </Field>
      <div className="grid gap-2.5 sm:grid-cols-2">
        <Field label="Style">
          <CustomSelect
            value={props.preset}
            options={props.presets.map((p) => ({
              value: p.key,
              label: p.name,
              description: p.blurb || undefined,
            }))}
            onChange={props.onPreset}
            ariaLabel="Style"
            style={FULL_WIDTH}
            testId="quiz-v2-style"
          />
        </Field>
        <Field label="Length" labelId={lengthId}>
          <div>
            <Toggle
              options={props.lengths}
              value={props.length}
              onChange={props.onLength}
              testid="quiz-v2-length"
              labelledBy={lengthId}
            />
          </div>
        </Field>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-2">
        <Raised
          tone="accent"
          fill="solid"
          size="lg"
          onClick={props.onStart}
          disabled={Boolean(props.blocked) || props.busy}
          data-testid="quiz-v2-start"
        >
          {props.starting ? "Starting…" : "Start quiz"}
        </Raised>
        <Button variant="secondary" onClick={props.onAdvanced} disabled={props.busy} data-testid="quiz-v2-advanced-open">
          More options
        </Button>
        {/* A disabled button with no reason reads as a broken page. */}
        {props.blocked ? (
          <span className="text-sm text-text-muted" data-testid="quiz-v2-start-why">
            {props.blocked}
          </span>
        ) : (
          <span className="ml-auto text-md text-text-dim" data-testid="quiz-v2-start-summary">
            {props.summary}
          </span>
        )}
      </div>
    </section>
  );
}
