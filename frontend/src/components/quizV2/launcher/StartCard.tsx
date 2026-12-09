"use client";

/**
 * Start a quiz: what it is on, how long it is, and one button.
 *
 * The student does not pick question types here. A quiz from this card is
 * the default mix; anything else is the Advanced panel's.
 */

import React from "react";

import { CustomSelect } from "@/components/CustomSelect";
import { Button } from "@/components/ui/Button";
import { Toggle } from "@/components/ui/Toggle";

import { Raised } from "../kit";
import { Field } from "./Field";
import type { SubjectOption } from "./launcherModel";

const FULL_WIDTH = { display: "block" } as const;

export interface StartCardProps {
  options: SubjectOption[];
  /** The chosen option's key. */
  subject: string;
  onSubject: (key: string) => void;
  lengths: { value: string; label: string }[];
  length: string;
  onLength: (key: string) => void;
  /** Why Start cannot be pressed, when it cannot. */
  blocked?: string | null;
  /** A quiz is being opened, from this card or another. */
  busy: boolean;
  /** This card's own Start is the one in flight. */
  starting: boolean;
  onStart: () => void;
  onAdvanced: () => void;
}

export function StartCard(props: StartCardProps) {
  const headingId = React.useId();
  const lengthId = React.useId();
  const chosen = props.options.find((o) => o.key === props.subject) ?? props.options[0];
  return (
    <section
      aria-labelledby={headingId}
      className="card flex min-w-0 flex-col gap-5 p-6 lg:col-span-2"
      data-testid="quiz-v2-start-card"
    >
      <h2 id={headingId} className="h-serif m-0 text-2xl text-text">
        Start a quiz
      </h2>
      <Field label="What are you studying for?">
        <CustomSelect
          value={chosen?.key ?? ""}
          options={props.options.map((o) => ({
            value: o.key,
            label: o.label,
            description: o.sub,
            testId: `quiz-v2-subject-option-${o.key}`,
          }))}
          onChange={props.onSubject}
          ariaLabel="What are you studying for?"
          style={FULL_WIDTH}
          testId="quiz-v2-subject"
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
      {chosen && (
        <p className="m-0 text-md text-text-dim" data-testid="quiz-v2-start-summary">
          Quiz on: <span className="font-semibold text-text">{chosen.label}</span>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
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
        <Button variant="ghost" onClick={props.onAdvanced} disabled={props.busy} data-testid="quiz-v2-advanced-open">
          Advanced
        </Button>
        {/* A disabled button with no reason reads as a broken page. */}
        {props.blocked && (
          <span className="text-sm text-text-muted" data-testid="quiz-v2-start-why">
            {props.blocked}
          </span>
        )}
      </div>
    </section>
  );
}
