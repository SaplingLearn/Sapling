"use client";

/**
 * Start a quiz: what it is on, its style, how long it is, and one button.
 *
 * Style is the question mix (the config's presets). Picking concepts by
 * hand, files, or an exam to copy is the Advanced panel's, behind More
 * options.
 */

import React from "react";

import { CustomSelect } from "@/components/CustomSelect";
import { cn } from "@/lib/cn";

import { Raised } from "../kit";
import { Field, StyleAndLength, type StyleAndLengthProps } from "./Field";
import { HomeButton, HomeCard, NOTE_PLACE } from "./homeKit";
import type { SubjectOption } from "./launcherModel";

export interface StartCardProps extends Omit<StyleAndLengthProps, "styleTestId" | "lengthTestId"> {
  options: SubjectOption[];
  /** The chosen option's key. */
  subject: string;
  onSubject: (key: string) => void;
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
  const chosen = props.options.find((o) => o.key === props.subject) ?? props.options[0];
  return (
    <HomeCard title="Start a quiz" className={props.className} testid="quiz-v2-start-card">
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
          className="w-full"
          testId="quiz-v2-subject"
        />
      </Field>
      <StyleAndLength
        presets={props.presets}
        preset={props.preset}
        onPreset={props.onPreset}
        lengths={props.lengths}
        length={props.length}
        onLength={props.onLength}
        styleTestId="quiz-v2-style"
        lengthTestId="quiz-v2-length"
      />
      {/* What the quiz will be (or why there is none), then the buttons,
          the primary last. The note sits beside the buttons while it fits
          there, and on its own line above them when it does not. */}
      <div className="flex flex-wrap items-center justify-end gap-2">
        {props.blocked ? (
          // A disabled button with no reason reads as a broken page.
          <span className={cn(NOTE_PLACE, "text-sm text-text-muted")} data-testid="quiz-v2-start-why">
            {props.blocked}
          </span>
        ) : (
          <span className={cn(NOTE_PLACE, "text-md text-text-dim")} data-testid="quiz-v2-start-summary">
            {props.summary}
          </span>
        )}
        <HomeButton onClick={props.onAdvanced} disabled={props.busy} data-testid="quiz-v2-advanced-open">
          More options
        </HomeButton>
        <Raised
          tone="accent"
          fill="solid"
          size="lg"
          className="h-10"
          onClick={props.onStart}
          disabled={Boolean(props.blocked) || props.busy}
          data-testid="quiz-v2-start"
        >
          {props.starting ? "Starting…" : "Start quiz"}
        </Raised>
      </div>
    </HomeCard>
  );
}
