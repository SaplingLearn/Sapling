import React from "react";

import { cn } from "@/lib/cn";

/**
 * The pages beside what was found, each scrolling on its own; one column,
 * pages first, where there is no room for two.
 */
export function DocumentBody({ pages, found, tall }: {
  pages: React.ReactNode;
  found: React.ReactNode;
  /** The pages scroll in a box of their own on a phone; a short notice does not. */
  tall: boolean;
}) {
  return (
    <div className="@container md:h-full">
      <div className="flex flex-col md:h-full md:overflow-y-auto @min-[820px]:flex-row @min-[820px]:overflow-hidden">
        <div className={cn("min-w-0 shrink-0 @min-[820px]:h-full @min-[820px]:flex-1", tall && "h-[62dvh] md:max-h-full")}>{pages}</div>
        {/* tabIndex: this column scrolls, and can hold no control at all. */}
        <aside
          aria-label="What Sapling found"
          tabIndex={0}
          className="border-t border-border bg-bg focus-visible:-outline-offset-2 @min-[820px]:h-full @min-[820px]:w-92 @min-[820px]:shrink-0 @min-[820px]:overflow-y-auto @min-[820px]:border-t-0 @min-[820px]:border-l"
        >
          {found}
        </aside>
      </div>
    </div>
  );
}
