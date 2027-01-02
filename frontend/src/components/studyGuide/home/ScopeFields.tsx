"use client";
import React from "react";

import { CustomSelect } from "@/components/CustomSelect";
import type { EnrolledCourse } from "@/lib/api";
import { cn } from "@/lib/cn";
import { courseSelectOptions } from "@/lib/courseSelectOptions";
import type { ScopeOption } from "@/lib/studyGuide/types";

import { FIELD_NOTE, Field, TEXT_ACTION } from "./Field";
import { GuideGlyph } from "./GuideGlyphs";
import { scopeKey, scopeNote } from "./newGuideModel";

const FULL_WIDTH = { display: "block" } as const;

/**
 * Which class the guide is for: the student's courses in the term. Shown
 * where the dialog is not opened on one fixed class (the Study Guides page,
 * a link with no class); the Study hub names its class in the header instead.
 */
export function ClassField({
  courses, ready, failed, onRetry, value, onChange, testId = "guide-new-class",
}: {
  courses: EnrolledCourse[];
  /** The course list has answered. */
  ready: boolean;
  /** The course list could not be read: the student may well have classes. */
  failed: boolean;
  onRetry: () => void;
  value: string;
  onChange: (courseId: string) => void;
  testId?: string;
}) {
  const none = ready && courses.length === 0;
  return (
    <Field label="Class" aside={none ? <span className={FIELD_NOTE}>Add a class first to make a guide.</span> : undefined}>
      <CustomSelect
        value={value}
        options={courseSelectOptions(courses).map(option => ({ ...option, testId: `${testId}-option-${option.value}` }))}
        onChange={onChange}
        placeholder={failed ? "Not available" : ready ? "Choose a class" : "Loading…"}
        ariaLabel="Class"
        disabled={courses.length === 0}
        style={FULL_WIDTH}
        testId={testId}
      />
      {failed && (
        <p className={cn(FIELD_NOTE, "m-0")} role="alert">
          Couldn&apos;t load your classes.{" "}
          <button type="button" className={TEXT_ACTION} data-testid={`${testId}-retry`} onClick={onRetry}>Try again</button>
        </p>
      )}
    </Field>
  );
}

const SCOPE_GLYPH = { exam: "exam", assignment: "assignment", course: "course" } as const;

/** Arrow keys move the choice along the tiles, as in any radio group. */
function arrowTarget(key: string, at: number, count: number): number | null {
  if (key === "ArrowRight" || key === "ArrowDown") return (at + 1) % count;
  if (key === "ArrowLeft" || key === "ArrowUp") return (at - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}

/**
 * What the guide is for: one tile per scope the class offers (its exams,
 * assignments and the whole course), three across, wrapping, and scrolling
 * past three rows. A radio group: one tab stop, arrows move the choice.
 */
export function ScopeTiles({
  scopes, placeholder, value, onChange, testId = "guide-new-scope",
}: {
  scopes: ScopeOption[];
  /** What the field says while the class has no scopes to offer. */
  placeholder: string;
  /** The chosen scope's key (`scopeKey`), "" when there is none. */
  value: string;
  onChange: (key: string) => void;
  testId?: string;
}) {
  const labelId = React.useId();
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const chosen = scopes.findIndex(scope => scopeKey(scope) === value);
  const onKeyDown = (event: React.KeyboardEvent, at: number) => {
    const next = arrowTarget(event.key, at, scopes.length);
    if (next === null) return;
    event.preventDefault();
    onChange(scopeKey(scopes[next]));
    refs.current[next]?.focus();
  };
  return (
    <Field label="Studying for" labelId={labelId}>
      {scopes.length === 0 ? (
        <p className={cn(FIELD_NOTE, "m-0")} data-testid={testId}>{placeholder}</p>
      ) : (
        <div
          role="radiogroup"
          aria-labelledby={labelId}
          data-testid={testId}
          className="grid max-h-56 grid-cols-3 gap-2 overflow-y-auto overscroll-contain p-0.5"
        >
          {scopes.map((scope, i) => {
            const key = scopeKey(scope);
            const on = key === value;
            return (
              <button
                key={key}
                ref={el => { refs.current[i] = el; }}
                type="button"
                role="radio"
                aria-checked={on}
                tabIndex={on || (chosen < 0 && i === 0) ? 0 : -1}
                data-testid={`${testId}-option-${key}`}
                onClick={() => onChange(key)}
                onKeyDown={event => onKeyDown(event, i)}
                className={cn(
                  "flex min-w-0 cursor-pointer flex-col items-start gap-1 rounded-md border border-border-strong bg-bg-panel px-3 py-2.5 text-left font-sans text-text hover:bg-ink-50",
                  on && "border-accent bg-sap-50 inset-ring inset-ring-accent hover:bg-sap-50",
                )}
              >
                <span className="flex text-accent"><GuideGlyph name={SCOPE_GLYPH[scope.kind]} size={18} /></span>
                <span className="w-full truncate text-md font-semibold">{scope.title}</span>
                <span className="text-sm leading-snug text-ink-500">{scopeNote(scope)}</span>
              </button>
            );
          })}
        </div>
      )}
    </Field>
  );
}
