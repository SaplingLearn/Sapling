import React, { useState } from "react";

import { cn } from "@/lib/cn";
import { parsePageInput } from "@/lib/original/zoom";

import { IconButton } from "./IconButton";

interface Props {
  page: number;
  total: number;
  onGo: (page: number) => void;
  listOpen: boolean;
  onToggleList: () => void;
}

/** The page list's toggle and "page N / total". */
export function PageTools({ page, total, onGo, listOpen, onToggleList }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const next = draft === null ? null : parsePageInput(draft, total);
    if (next !== null) onGo(next);
    setDraft(null);
  };
  return (
    <div className="flex items-center gap-1.5 max-md:hidden">
      <IconButton
        label="Page list"
        icon="pages"
        data-testid="original-pages-toggle"
        aria-pressed={listOpen}
        className={cn(listOpen && "bg-sap-50 text-brand-forest")}
        onClick={onToggleList}
      />
      <div className="flex items-center gap-1.5 text-base text-ink-600 tabular-nums whitespace-nowrap">
        <input
          data-testid="original-page-input"
          aria-label="Page number"
          inputMode="numeric"
          value={draft ?? String(page)}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") setDraft(null);
          }}
          className="w-11 h-7.5 px-1 text-center rounded-sm border border-border-strong bg-bg-input text-ink-800 [font-family:inherit] text-base tabular-nums"
        />
        <span data-testid="original-page-count">/ {total}</span>
      </div>
    </div>
  );
}
