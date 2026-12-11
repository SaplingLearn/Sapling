"use client";
// The Tutor's small text action ("Open the map", "All 8",
// "Select all"): the app's text link (`btn--link`) at the body size, a 16px
// icon before its words (whatever size the caller drew it at), or the words
// alone when it has none (the Tutor sidebar's "All", owner 2026-12-05);
// hover only darkens the text (owner, 2026-12-05: no pill behind it). The
// course page's section heads, the Tutor sidebar, the Plans pages
// and Today's plan all use it, so the same kind of action looks the same
// everywhere. Not for a primary or secondary button (Start, New plan).
import React from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";

/** The action's classes; a caller's `className` is merged after them. Disabled
 *  it is the lighter ink, never an opacity dim on its words (ink-400: still
 *  over 3:1 on the Tutor's surfaces, so it can be read). */
export const SECTION_ACTION = "btn btn--link text-md disabled:text-ink-400 aria-disabled:text-ink-400";

/** One action: a link with `href`, else a button. */
export function SectionAction({ icon, label, href, onClick, testId, className, ariaLabel, describedBy, disabled, ariaDisabled }: {
  /** Drawn before the words; omitted, the action is the words alone. */
  icon?: React.ReactNode;
  label: string;
  href?: string;
  onClick?: () => void;
  testId: string;
  className?: string;
  /** The accessible name, when the words alone are too short ("All"). */
  ariaLabel?: string;
  describedBy?: string;
  disabled?: boolean;
  /** Inert but still focusable (a start in flight). */
  ariaDisabled?: boolean;
}) {
  const body = icon == null ? label : <><span aria-hidden="true" className="inline-flex [&>svg]:size-4">{icon}</span>{label}</>;
  const cls = cn(SECTION_ACTION, className);
  return href
    ? <Link href={href} className={cls} data-testid={testId} aria-label={ariaLabel} aria-describedby={describedBy}>{body}</Link>
    : (
      <button type="button" className={cls} onClick={onClick} data-testid={testId} aria-label={ariaLabel}
        aria-describedby={describedBy} disabled={disabled} aria-disabled={ariaDisabled}>
        {body}
      </button>
    );
}
