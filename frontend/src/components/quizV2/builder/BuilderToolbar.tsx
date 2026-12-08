"use client";

/**
 * The row under the header (`Quiz Launcher 7.dc.html`, frames 7.5, 7.6, 7.12
 * and 7.13): search, "Focus on", and the By unit / Map switch.
 */

import React from "react";

import { Icon } from "@/components/Icon";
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
      // The dropdown first; a second Escape is the page's.
      e.stopPropagation();
      setFocused(false);
    }
  };

  return (
    <div className="relative min-w-0 flex-1">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-text-muted"
      >
        <Icon name="search" size={15} />
      </span>
      <input
        type="text"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? `${id}-list` : undefined}
        aria-activedescendant={open ? optionId(Math.min(active, total - 1)) : undefined}
        aria-autocomplete="list"
        value={query}
        onChange={(e) => {
          onQuery(e.target.value);
          setActive(0);
          setFocused(true);
        }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={onKeyDown}
        placeholder="Search concepts or describe what you need…"
        aria-label="Search concepts or describe what you need"
        className={cn(
          "h-11.5 w-full rounded-lg border bg-bg-panel pl-10.5 pr-4 text-lg text-text outline-none placeholder:text-text-muted",
          open || focused
            ? "border-brand-forest-bright ring-3 ring-accent-soft"
            : "border-border",
        )}
        data-testid="quiz-v2-builder-search"
      />
      {open && (
        <div
          id={`${id}-list`}
          role="listbox"
          aria-label="Matches"
          // The options are never focused; the input is, and keeps the
          // caret while the pointer picks.
          onMouseDown={(e) => e.preventDefault()}
          className="absolute inset-x-0 top-13 z-30 rounded-lg border border-border bg-bg-panel p-1.5 shadow-lg"
          data-testid="quiz-v2-builder-search-list"
        >
          {build && (
            <>
              <div
                id={optionId(0)}
                role="option"
                aria-selected={active === 0}
                onClick={() => choose(0)}
                className={cn(
                  "flex h-12 cursor-pointer items-center gap-3 rounded-md px-3",
                  active === 0 ? "bg-accent-soft" : "hover:bg-bg-subtle",
                )}
                data-testid="quiz-v2-builder-build"
              >
                <span
                  aria-hidden="true"
                  className="grid size-7 shrink-0 place-items-center rounded-md bg-sap-100 text-accent"
                >
                  <Icon name="sparkle" size={14} />
                </span>
                <span className="flex-1 text-md font-semibold text-text">
                  Build a quiz: {query.trim()}
                </span>
                <span className="whitespace-nowrap text-sm text-text-muted">
                  Adds {conceptCount(build.ids.length)}
                </span>
              </div>
              {rows.length > 0 && (
                <div className="px-3 pb-1 pt-2.5 text-2xs uppercase tracking-wider text-text-muted">
                  Concepts
                </div>
              )}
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
                className={cn(
                  "flex h-11 cursor-pointer items-center gap-3 rounded-md px-3",
                  active === i ? "bg-bg-subtle" : "hover:bg-bg-subtle",
                )}
                data-testid={`quiz-v2-builder-match-${row.concept_id}`}
              >
                <Mark tile={row} size={22} />
                <span className="text-md font-semibold text-text">{row.name}</span>
                {flag && <span className="sr-only">{flag.label}</span>}
                <span className="flex-1" />
                <span className="whitespace-nowrap text-md text-text-muted">{row.unit}</span>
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
      triggerClass={cn(
        "inline-flex h-11.5 items-center gap-2.5 rounded-lg border-[1.5px] border-border-strong bg-bg-panel px-3.5 text-md font-semibold text-text",
        "[--raise:var(--raise-neutral)]",
        q.raised,
      )}
      options={options.map((o) => ({
        id: o.key ?? "",
        label: o.label,
        sub: o.sub,
        selected: o.key === exam,
      }))}
      onPick={(id) => onExam(keyOf(id))}
    >
      {(open) => (
        <>
          <Icon name="target" size={18} />
          <span className="font-medium opacity-85">Focus on</span>
          {exam ?? "All material"}
          <span aria-hidden="true" className={cn("transition-transform", open && "rotate-180")}>
            <Icon name="chevron-down" size={12} />
          </span>
        </>
      )}
    </BuilderMenu>
  );
}

// ── view ────────────────────────────────────────────────────────────────────

const VIEWS: { key: BuilderView; label: string; icon: string }[] = [
  { key: "unit", label: "By unit", icon: "book" },
  { key: "map", label: "Map", icon: "tree" },
];

export function BuilderViews({
  view,
  onView,
}: {
  view: BuilderView;
  onView: (v: BuilderView) => void;
}) {
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const to =
      e.key === "ArrowRight" || e.key === "ArrowDown"
        ? (i + 1) % VIEWS.length
        : e.key === "ArrowLeft" || e.key === "ArrowUp"
          ? (i + VIEWS.length - 1) % VIEWS.length
          : -1;
    if (to < 0) return;
    e.preventDefault();
    onView(VIEWS[to].key);
    refs.current[to]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label="Browse view"
      className="inline-flex shrink-0 gap-1 rounded-xl bg-bg-soft p-1"
    >
      {VIEWS.map((v, i) => {
        const on = v.key === view;
        return (
          <button
            key={v.key}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="radio"
            aria-checked={on}
            tabIndex={on ? 0 : -1}
            onClick={() => onView(v.key)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={cn(
              "inline-flex h-9.5 items-center gap-2 rounded-lg px-4 text-md transition-colors",
              on
                ? "bg-brand-forest font-bold text-text-on-fill shadow-[0_3px_0_var(--raise-accent)]"
                : "font-medium text-text-dim hover:bg-bg-panel/70",
            )}
            data-testid={`quiz-v2-builder-view-${v.key}`}
          >
            <Icon name={v.icon} size={15} />
            {v.label}
          </button>
        );
      })}
    </div>
  );
}
