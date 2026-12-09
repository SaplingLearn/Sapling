import React from "react";

/**
 * One labelled row of the quiz home's forms: the label, an optional note
 * beside it, and the control. `labelId` names a control that has no name of
 * its own.
 */
export function Field({
  label,
  labelId,
  hint,
  action,
  children,
}: {
  label: string;
  labelId?: string;
  hint?: React.ReactNode;
  /** A small control at the end of the label's row ("Clear"). */
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex min-h-5 flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <span className="label-micro" id={labelId}>
          {label}
        </span>
        {hint && <span className="text-sm text-text-muted">{hint}</span>}
        {action && <span className="ml-auto">{action}</span>}
      </div>
      {children}
    </div>
  );
}

/**
 * Escape on an open list (a `CustomSelect`) inside a dialog closes that
 * list. Without this the dialog takes the key first and closes itself, list
 * and all. The list is closed through its own button, which then has the
 * focus, so the next Escape still reaches the dialog.
 */
export function closeOpenList(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key !== "Escape") return;
  const button = event.currentTarget.querySelector<HTMLElement>(
    '[aria-haspopup="listbox"][aria-expanded="true"]',
  );
  if (!button) return;
  event.stopPropagation();
  button.click();
  button.focus();
}
