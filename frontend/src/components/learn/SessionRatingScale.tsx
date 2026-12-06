"use client";
import React from "react";
import { Button } from "@/components/ui";

/**
 * The "How was that session?" scale, as `feedback.rating` stores it (type
 * "session", routes/feedback.py): 1 is the worst session, 4 the best. The
 * wrap-up asks it (WrapUpRating) and the legacy tutor's dialog asks it
 * (SessionFeedbackFlow); both draw the design's row (Chat.dc.html "Wrap-up"):
 * four small buttons, each its digit and its word.
 */
export const SESSION_RATINGS: readonly { value: number; label: string }[] = [
  { value: 1, label: "Frustrating" },
  { value: 2, label: "Just okay" },
  { value: 3, label: "Productive" },
  { value: 4, label: "Great" },
];

export function SessionRatingScale({
  value,
  onSelect,
  disabled,
  testIdPrefix,
}: {
  value: number | null;
  onSelect: (rating: number) => void;
  disabled?: boolean;
  testIdPrefix?: string;
}) {
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {SESSION_RATINGS.map((r) => (
        <Button
          key={r.value}
          data-testid={testIdPrefix ? `${testIdPrefix}-${r.value}` : undefined}
          aria-pressed={value === r.value}
          disabled={disabled}
          onClick={() => onSelect(r.value)}
          size="sm"
          className="aria-pressed:border-accent aria-pressed:bg-accent-soft"
        >
          {r.value} · {r.label}
        </Button>
      ))}
    </div>
  );
}
