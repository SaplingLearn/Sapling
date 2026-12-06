"use client";
// The student's stated confidence (learning-loop spec §13 A127): "Guessing" /
// "Fairly sure" / "Sure" on the loop's check and probe cards and on Study's
// review card — never the post-test, which stays tool-free and minimal. It is
// optional: a student who skips it sends nothing (the backend records the
// confidence as absent, never as a default), and it never delays or blocks
// submitting (choosing makes no request; Submit never waits on it). The backend
// maps the label onto the §3.3 misconception rule's scale and keeps it with the
// evidence for the admin's calibration report.
//
// Design (Chat.dc.html `.x-qfoot`): the card's foot row opens with the three
// levels as a `seg` — no visible label; clicking the chosen level again takes
// it back, so skipping stays possible after a click.
//
// Accessibility: a radio group named "How sure?" (the WAI-ARIA radio pattern,
// shared with the multiple-choice options' keys through `useRadioGroup`). One
// tab stop — the chosen level, or the first while none is — the arrow keys
// move AND choose (wrapping; Home / End for the ends), and Space / Enter
// choose the focused level (A127 (b)) — they never take it back: a level the
// arrows just chose stays chosen when Enter or Space follows (a keyboard
// activation is a click with `detail` 0; only a pointer's click on the chosen
// level clears it). Every testid is `${testIdPrefix}…`.
import React from "react";
import type { StudentConfidence } from "@/lib/api";
import { useRadioGroup } from "./useRadioGroup";

/** The three levels, in scale order (backend params.STUDENT_CONFIDENCE_LEVELS). */
export const CONFIDENCE_LEVELS: readonly { level: StudentConfidence; label: string }[] = [
  { level: "guessing", label: "Guessing" },
  { level: "fairly_sure", label: "Fairly sure" },
  { level: "sure", label: "Sure" },
];

const LEVELS = CONFIDENCE_LEVELS.map((o) => o.level);

export function ConfidenceControl({
  testIdPrefix,
  value,
  onChange,
  disabled = false,
}: {
  testIdPrefix: string;
  /** The chosen level; null = none (skipped). */
  value: StudentConfidence | null;
  onChange: (value: StudentConfidence | null) => void;
  disabled?: boolean;
}) {
  const group = useRadioGroup(LEVELS, value, onChange);
  return (
    <div role="radiogroup" aria-label="How sure?" data-testid={testIdPrefix} className="seg">
      {CONFIDENCE_LEVELS.map((o, i) => (
        <button
          key={o.level}
          {...group.optionProps(i)}
          type="button"
          data-testid={`${testIdPrefix}-${o.level}`}
          className="seg__opt label-micro"
          disabled={disabled}
          onClick={(e) => onChange(value === o.level && e.detail > 0 ? null : o.level)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
