"use client";
import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { SearchField } from "@/components/ui/SearchField";

import type { SortKey } from "./guidesModel";
import s from "./home.module.css";
import { SortMenu } from "./SortMenu";

export interface GuidesToolbarProps {
  query: string;
  onQuery: (query: string) => void;
  sort: SortKey;
  onSort: (sort: SortKey) => void;
  /** Only the guides saved to the Library are shown. */
  savedOnly: boolean;
  onSavedOnly: (savedOnly: boolean) => void;
  onNew: () => void;
}

/** Search, sort and Saved side by side on the left, "New study guide" on the right. */
export function GuidesToolbar({ query, onQuery, sort, onSort, savedOnly, onSavedOnly, onNew }: GuidesToolbarProps) {
  return (
    <div className={s.toolbar}>
      {/* Its own row once the toolbar is narrow; sort, Saved and New share the next. */}
      <SearchField
        size="lg"
        className="flex-[0_1_354px] @max-[720px]/guideshome:basis-full"
        testid="guides-search"
        placeholder="Search your guides"
        label="Search your study guides"
        value={query}
        onChange={onQuery}
      />
      <SortMenu value={sort} onChange={onSort} />
      <button
        type="button"
        className={`btn ${s.savedOnly}`}
        data-testid="guides-saved-only"
        aria-pressed={savedOnly}
        title="Show only the guides saved to your Library"
        onClick={() => onSavedOnly(!savedOnly)}
      >
        <Icon name="library" size={14} />
        Saved
      </button>
      <Button variant="primary" className={s.newGuide} data-testid="guides-new" onClick={onNew}>
        <Icon name="plus" size={14} /> New study guide
      </Button>
    </div>
  );
}
