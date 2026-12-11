"use client";
import React from "react";
import { Button } from "@/components/ui";

/**
 * The "How was that session?" scale, as `feedback.rating` stores it (type
 * "session", routes/feedback.py): 1 is the worst session, 4 the best. The
 * wrap-up asks it (WrapUpRating) and the legacy tutor's dialog asks it
 * (SessionFeedbackFlow); both draw main's row (SessionFeedbackFlow on main):
 * four equal boxes, each its digit in the serif face, its word the button's
 * name and its hover title.
 */
export const SESSION_RATINGS: readonly { value: number; label: string }[] = [
  { value: 1, label: "Frustrating" },
  { value: 2, label: "Just okay" },
  { value: 3, label: "Productive" },
  { value: 4, label: "Great session" },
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
    <div className="flex w-96 max-w-full gap-2">
      {SESSION_RATINGS.map((r) => (
        <Button
          key={r.value}
          data-testid={testIdPrefix ? `${testIdPrefix}-${r.value}` : undefined}
          aria-pressed={value === r.value}
          aria-label={r.label}
          title={r.label}
          disabled={disabled}
          onClick={() => onSelect(r.value)}
          className="h-serif flex-1 justify-center rounded-md px-1 py-3.5 text-xl text-text-dim aria-pressed:border-accent-border aria-pressed:bg-accent-soft aria-pressed:text-accent"
        >
          {r.value}
        </Button>
      ))}
    </div>
  );
}
