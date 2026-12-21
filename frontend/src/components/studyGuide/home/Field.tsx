import React from "react";

import { cn } from "@/lib/cn";

/** A field's label: small, semibold, quiet. */
export const FIELD_LABEL = "text-sm font-semibold text-ink-500";
/** A field's one-line note under or beside it. */
export const FIELD_NOTE = "text-sm text-ink-500";
/** A small text action (Suggested / All / None, Try again): a finger-sized target. */
export const TEXT_ACTION =
  "inline-flex min-h-8 cursor-pointer items-center rounded-xs border-0 bg-transparent px-2 font-sans text-sm font-semibold text-brand-forest hover:bg-accent-soft";

/**
 * One labelled block of the New study guide form: the label, anything on the
 * right of it (`aside`), then the control. `labelId` is the label's id, for a
 * control that has no name of its own to be named by it.
 */
export function Field({
  label, labelId, aside, className, children,
}: {
  label: string;
  labelId?: string;
  aside?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-2", className)}>
      <div className="flex min-h-5 flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <span className={FIELD_LABEL} id={labelId}>{label}</span>
        {aside}
      </div>
      {children}
    </div>
  );
}
