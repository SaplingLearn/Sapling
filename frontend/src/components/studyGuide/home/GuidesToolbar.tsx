"use client";
import React from "react";

import { Icon } from "@/components/Icon";
import { Button } from "@/components/ui";
import { SearchField } from "@/components/ui/SearchField";
import { SearchFieldMenu } from "@/components/ui/SearchFieldMenu";

import { SORTS, type SortKey } from "./guidesModel";
import s from "./home.module.css";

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

/** Search (with its sort inside it) and Saved on the left, "New study guide" on the right. */
export function GuidesToolbar({ query, onQuery, sort, onSort, savedOnly, onSavedOnly, onNew }: GuidesToolbarProps) {
  return (
    <div className={s.toolbar}>
      {/* Its own row at 720px and narrower (`@max-[721px]` is width < 721); Saved and New share the next. */}
      <SearchField
        size="lg"
        className="flex-[0_1_490px] @max-[721px]/guideshome:basis-full"
        testid="guides-search"
        placeholder="Search your guides"
        label="Search your study guides"
        value={query}
        onChange={onQuery}
        trailing={
          <SearchFieldMenu
            label="Sort"
            size="lg"
            testid="guides-sort"
            value={sort}
            options={SORTS.map(o => ({ value: o.key, label: o.label }))}
            onChange={onSort}
          />
        }
      />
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
