import React from "react";

/** A Settings section's title, one line about it, and at most one action
 *  beside them. Every section of the page opens with it. */
export function SectionHeader({ title, lead, action }: { title: string; lead: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-3 flex-wrap mb-5">
      <div>
        <h2 className="h-serif text-2xl m-0">{title}</h2>
        <p className="text-sm text-text-dim mt-1 mb-0">{lead}</p>
      </div>
      {action}
    </div>
  );
}
