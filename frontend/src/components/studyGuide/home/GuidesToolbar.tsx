"use client";
import React from "react";

import { Icon } from "@/components/Icon";
import { SearchField } from "@/components/ui/SearchField";
import { SearchFieldMenu } from "@/components/ui/SearchFieldMenu";
import { cn } from "@/lib/cn";

import { SORTS, type SortKey } from "./guidesModel";

export interface GuidesToolbarProps {
  query: string;
  onQuery: (query: string) => void;
  sort: SortKey;
  onSort: (sort: SortKey) => void;
  /** Only the guides saved to the Library are shown. */
  savedOnly: boolean;
  onSavedOnly: (savedOnly: boolean) => void;
}

/** A toolbar's pressed filter (here: only the guides saved to the Library;
 *  the Flashcards page's toolbar draws its own the same way). */
export const FILTER_BUTTON = cn(
  "inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-md border border-border-strong bg-bg-panel px-3",
  "text-md font-semibold whitespace-nowrap text-text transition-colors duration-(--dur-fast) hover:bg-bg-subtle",
  "aria-pressed:border-accent-border aria-pressed:bg-accent-soft aria-pressed:text-brand-forest",
);

/**
 * The Study guides page's toolbar, on the right of "Your guides": search
 * (with its sort inside it) and Saved. It filters both lists on the page.
 */
export function GuidesToolbar({ query, onQuery, sort, onSort, savedOnly, onSavedOnly }: GuidesToolbarProps) {
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-2">
      <SearchField
        size="sm"
        className="w-85 max-w-full flex-initial"
        testid="guides-search"
        placeholder="Search your guides"
        label="Search your study guides"
        value={query}
        onChange={onQuery}
        trailing={
          <SearchFieldMenu
            label="Sort"
            size="sm"
            testid="guides-sort"
            value={sort}
            options={SORTS.map(o => ({ value: o.key, label: o.label }))}
            onChange={onSort}
          />
        }
      />
      <button
        type="button"
        className={FILTER_BUTTON}
        data-testid="guides-saved-only"
        aria-pressed={savedOnly}
        title="Show only the guides saved to your Library"
        onClick={() => onSavedOnly(!savedOnly)}
      >
        <Icon name="library" size={13} />
        Saved
      </button>
    </div>
  );
}
