"use client";

/**
 * The row under the header (`Quiz Launcher 7.dc.html`, frames 7.5, 7.6, 7.12
 * and 7.13): search, "Focus on", and the By unit / Map switch.
 *
 * Each is the house control: the field is `ui/SearchField`, "Focus on" is
 * `ui/Menu` behind a `ui/Button` (through `BuilderMenu`), and the switch is
 * `ui/SegmentedControl`. The one thing drawn here is the list of matches
 * under the field, because `SearchField` is deliberately not a combobox; it
 * wears `ui/Menu`'s card and rows.
 */

import React from "react";

import { Icon } from "@/components/Icon";
import { SearchField } from "@/components/ui/SearchField";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { cn } from "@/lib/cn";
import type { QuizV2ConceptTile } from "@/lib/quizV2/types";

import { quizStyles as q } from "../kit";
import { Mark } from "./BuilderCard";
import { BuilderMenu } from "./BuilderMenu";
import { conceptCount, focusOptions, nameMatches } from "./builderModel";
import { flagOf } from "../setup/ConceptCard";

export type BuilderView = "unit" | "map";

/** What a plain-language request turns into. The Builder does not read the
 *  request itself: the screen that owns the model does, and hands back the
 *  concepts and the line the toast says. */
export interface BuildResult {
  ids: string[];
  message: string;
}

// ── search ──────────────────────────────────────────────────────────────────

/** A match: `ui/Menu`'s row, as a listbox option. */
const ROW =
  "flex min-h-11 cursor-pointer items-center gap-3 rounded-sm px-3 text-base font-medium text-text hover:bg-bg-subtle";

export function BuilderSearch({
  query,
  onQuery,
  concepts,
  interpret,
  onPickConcept,
  onBuild,
}: {
  query: string;
  onQuery: (q: string) => void;
  concepts: QuizV2ConceptTile[];
  interpret?: (query: string) => BuildResult | null;
  onPickConcept: (id: string) => void;
  onBuild: (result: BuildResult) => void;
}) {
  const [focused, setFocused] = React.useState(false);
  const [active, setActive] = React.useState(0);
  const id = React.useId();

  const build = interpret && query.trim() ? interpret(query) : null;
  const rows = nameMatches(concepts, query);
  // The build row is the first option, so Enter on a request builds it.
  const total = (build ? 1 : 0) + rows.length;
  const open = focused && total > 0;
  const optionId = (i: number) => `${id}-opt-${i}`;

  const choose = (i: number) => {
    if (build && i === 0) onBuild(build);
    else {
      const row = rows[i - (build ? 1 : 0)];
      if (row) onPickConcept(row.concept_id);
    }
    setFocused(false);
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (total === 0) return;
      e.preventDefault();
      setFocused(true);
      setActive((a) => (a + (e.key === "ArrowDown" ? 1 : total - 1)) % total);
    } else if (e.key === "Enter" && open) {
      e.preventDefault();
      choose(Math.min(active, total - 1));
    } else if (e.key === "Escape" && open) {
      // The dropdown first. `preventDefault` is how the field knows this
      // Escape is spent: the next one clears the text (the field's own
      // two-step), and one after that is the page's.
      e.preventDefault();
      e.stopPropagation();
      setFocused(false);
    }
  };

  return (
    <div className="relative min-w-0 flex-1">
      <SearchField
        value={query}
        onChange={(next) => {
          onQuery(next);
          setActive(0);
          setFocused(true);
        }}
        label="Search concepts or describe what you need"
        placeholder="Search concepts or describe what you need…"
        onKeyDown={onKeyDown}
        inputProps={{
          role: "combobox",
          "aria-expanded": open,
          "aria-controls": open ? `${id}-list` : undefined,
          "aria-activedescendant": open ? optionId(Math.min(active, total - 1)) : undefined,
          "aria-autocomplete": "list",
          onFocus: () => setFocused(true),
          onBlur: () => setFocused(false),
        }}
        testid="quiz-v2-builder-search"
      />
      {open && (
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label="Matches"
          // The options are never focused; the input is, and keeps the
          // caret while the pointer picks.
          onMouseDown={(e) => e.preventDefault()}
          className="fade-in absolute inset-x-0 top-full z-30 mt-1.5 flex flex-col gap-0.5 rounded-md border border-border bg-bg-panel p-1.5 shadow-lg"
          data-testid="quiz-v2-builder-search-list"
        >
          {build && (
            <>
              <div
                id={optionId(0)}
                role="option"
                aria-selected={active === 0}
                onClick={() => choose(0)}
                className={cn(ROW, active === 0 && "bg-bg-subtle")}
                data-testid="quiz-v2-builder-build"
              >
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-sm bg-accent-soft text-accent"
                >
                  <Icon name="sparkle" size={14} />
                </span>
                <span className="flex-1">Build a quiz: {query.trim()}</span>
                <span className="whitespace-nowrap text-md font-normal text-text-muted">
                  Adds {conceptCount(build.ids.length)}
                </span>
              </div>
              {rows.length > 0 && <div className="label-micro px-3 pb-1 pt-2">Concepts</div>}
            </>
          )}
          {rows.map((row, r) => {
            const i = r + (build ? 1 : 0);
            const flag = flagOf(row);
            return (
              <div
                key={row.concept_id}
                id={optionId(i)}
                role="option"
                aria-selected={active === i}
                onClick={() => choose(i)}
                className={cn(ROW, active === i && "bg-bg-subtle")}
                data-testid={`quiz-v2-builder-match-${row.concept_id}`}
              >
                <Mark tile={row} size={22} />
                <span>{row.name}</span>
                {flag && <span className="sr-only">{flag.label}</span>}
                <span className="flex-1" />
                <span className="whitespace-nowrap text-md font-normal text-text-muted">
                  {row.unit}
                </span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// ── focus on ────────────────────────────────────────────────────────────────

export function BuilderFocus({
  concepts,
  exam,
  onExam,
}: {
  concepts: QuizV2ConceptTile[];
  exam: string | null;
  onExam: (exam: string | null) => void;
}) {
  const options = focusOptions(concepts);
  if (options.length < 2) return null;
  const keyOf = (id: string) => options.find((o) => (o.key ?? "") === id)?.key ?? null;
  return (
    <BuilderMenu
      label="Focus on"
      testid="quiz-v2-builder-focus"
      panelWidth="w-75"
      align="right"
      // As tall as the field beside it, the way the Library pins its header
      // buttons to its search.
      triggerClass={cn("h-11 py-0", "[--raise:var(--raise-neutral)]", q.raised)}
      options={options.map((o) => ({
        id: o.key ?? "",
        label: o.label,
        sub: o.sub,
        selected: o.key === exam,
      }))}
      onPick={(id) => onExam(keyOf(id))}
    >
      <Icon name="target" size={16} />
      <span className="text-text-muted">Focus on</span>
      <span className="font-semibold">{exam ?? "All material"}</span>
    </BuilderMenu>
  );
}

// ── view ────────────────────────────────────────────────────────────────────

const VIEWS: { value: BuilderView; label: string }[] = [
  { value: "unit", label: "By unit" },
  { value: "map", label: "Map" },
];

export function BuilderViews({
  view,
  onView,
}: {
  view: BuilderView;
  onView: (v: BuilderView) => void;
}) {
  return (
    <div className="shrink-0">
      <SegmentedControl<BuilderView>
        ariaLabel="Browse view"
        options={VIEWS}
        value={view}
        onChange={onView}
        // Each option is `quiz-v2-builder-view-<key>`.
        testid="quiz-v2-builder-view"
      />
    </div>
  );
}
