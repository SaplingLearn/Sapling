import React, { useEffect, useRef } from "react";

import { IconButton } from "./IconButton";
import type { Find } from "./useFind";

function countLabel({ query, result }: Find): string {
  if (!query) return "";
  if (result.total > 0) return `${result.current} of ${result.total}`;
  return result.pending ? "Searching" : "No matches";
}

export function FindBar({ find }: { find: Find }) {
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => inputRef.current?.select(), [find.asked]);

  return (
    <div
      role="search"
      className="absolute top-2 right-4 max-md:right-2 max-md:left-2 z-10 flex items-center gap-0.5 p-1.5 rounded-md bg-bg-panel border border-border-strong shadow-md"
    >
      <input
        ref={inputRef}
        autoFocus
        data-testid="original-find-input"
        aria-label="Find in document"
        placeholder="Find in document"
        value={find.query}
        onChange={(e) => find.change(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            find.move(e.shiftKey);
          }
          if (e.key === "Escape") {
            e.preventDefault();
            find.close();
          }
        }}
        className="w-56 max-md:w-auto max-md:flex-1 min-w-0 h-8 px-2 rounded-sm border border-border-strong bg-bg-input text-ink-800 [font-family:inherit] text-base"
      />
      <span
        data-testid="original-find-count"
        aria-live="polite"
        className="min-w-20 px-1.5 text-center text-md text-text-muted tabular-nums whitespace-nowrap"
      >
        {countLabel(find)}
      </span>
      <IconButton label="Previous match" icon="up" data-testid="original-find-previous" disabled={!find.result.total} onClick={() => find.move(true)} />
      <IconButton label="Next match" icon="chevron" data-testid="original-find-next" disabled={!find.result.total} onClick={() => find.move(false)} />
      <IconButton label="Close find" icon="close" data-testid="original-find-close" onClick={find.close} />
    </div>
  );
}
