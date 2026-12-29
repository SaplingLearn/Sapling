"use client";
/**
 * The set dialog's concepts, the twin of the New study guide dialog's
 * materials (studyGuide/home/MaterialTiles.tsx): one checklist that scrolls
 * inside itself, so a course of a hundred concepts takes the room of ten. The
 * quick picks and the count are above it, a field that finds one by name over
 * the rows, and each unit heads its own concepts with a box that ticks them all.
 */
import React from "react";
import { Icon } from "@/components/Icon";
import { CheckBox } from "@/components/ui/Menu";
import { SearchField } from "@/components/ui/SearchField";
import { cn } from "@/lib/cn";
import { FIELD_NOTE, Field, TEXT_ACTION } from "../../studyGuide/home/Field";
import { cardsLabel, columnCheck, hasName, type MapColumn, type MapItem } from "./flashcardsModel";
import { findConcepts } from "./newSetModel";

/** Fewer than this many need no field to find one. */
const FIND_FROM = 10;

export interface SetConceptsProps {
  columns: MapColumn[];
  selected: string[];
  /** What the chosen scope suggests (a "Suggested" tag). */
  suggested: string[];
  onToggle: (name: string) => void;
  /** A unit's box, All and None: ticks or unticks several at once. */
  onMany: (names: string[], on: boolean) => void;
  onSuggested: () => void;
  /** Takes one of the student's own concepts off the list. */
  onRemove: (name: string) => void;
}

export function SetConcepts({ columns, selected, suggested, onToggle, onMany, onSuggested, onRemove }: SetConceptsProps) {
  const [query, setQuery] = React.useState("");
  const every = columns.flatMap(col => col.items.map(item => item.name));
  const picked = every.filter(name => hasName(selected, name)).length;
  const shown = findConcepts(columns, query);
  // A tag on every one of the course's concepts says nothing.
  const concepts = columns.flatMap(col => col.items).filter(item => item.status !== null).length;
  const tagged = suggested.length < concepts ? suggested : [];
  const aside = (
    <span className="flex flex-wrap items-center gap-x-1">
      <span className={FIELD_NOTE} data-testid="flashcards-set-picked">{picked} of {every.length} selected</span>
      <button type="button" className={TEXT_ACTION} onClick={onSuggested}>Suggested</button>
      <button type="button" className={TEXT_ACTION} onClick={() => onMany(every, true)}>All</button>
      <button type="button" className={TEXT_ACTION} onClick={() => onMany(every, false)}>None</button>
    </span>
  );
  return (
    <Field label="Concepts" aside={aside}>
      {every.length >= FIND_FROM && (
        <SearchField size="sm" label="Find a concept" placeholder="Find a concept" value={query} onChange={setQuery} testid="flashcards-set-find" />
      )}
      {shown.length === 0 && <p className={cn(FIELD_NOTE, "m-0 py-2")} role="status">No concept matches &ldquo;{query.trim()}&rdquo;.</p>}
      <div className="flex max-h-72 flex-col gap-3 overflow-y-auto overscroll-contain p-0.5">
        {shown.map(col => (
          <Unit key={col.label} col={col} selected={selected} tagged={tagged} onToggle={onToggle} onMany={onMany} onRemove={onRemove} />
        ))}
      </div>
    </Field>
  );
}

/** A box that is ticked, empty, or (a unit with part of it ticked) mixed. */
function TickBox({ state }: { state: "all" | "none" | "some" }) {
  if (state !== "some") return <CheckBox checked={state === "all"} />;
  return (
    <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center rounded-xs border border-accent bg-accent">
      <span className="h-0.5 w-2 rounded-full bg-accent-fg" />
    </span>
  );
}

function Unit({ col, selected, tagged, onToggle, onMany, onRemove }: {
  col: MapColumn;
  selected: string[];
  tagged: string[];
} & Pick<SetConceptsProps, "onToggle" | "onMany" | "onRemove">) {
  const { ticked, state } = columnCheck(selected, col.items);
  return (
    <section className="flex flex-col gap-1" aria-label={col.label}>
      <button
        type="button"
        role="checkbox"
        aria-checked={state === "some" ? "mixed" : state === "all"}
        aria-label={`Select all of ${col.label}`}
        onClick={() => onMany(col.items.map(item => item.name), state !== "all")}
        className="flex min-h-7 cursor-pointer items-center gap-2.5 rounded-xs border-0 bg-transparent px-2.5 text-left font-sans text-sm font-semibold text-text-dim hover:text-text"
      >
        <TickBox state={state} />
        <span className="min-w-0 flex-1 truncate">{col.label}</span>
        <span className="shrink-0 font-normal text-ink-500">{ticked} of {col.items.length}</span>
      </button>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {col.items.map(item => (
          <ConceptRow key={item.id} item={item} on={hasName(selected, item.name)} suggested={hasName(tagged, item.name)} onToggle={onToggle} onRemove={onRemove} />
        ))}
      </ul>
    </section>
  );
}

function ConceptRow({ item, on, suggested, onToggle, onRemove }: {
  item: MapItem;
  on: boolean;
  suggested: boolean;
} & Pick<SetConceptsProps, "onToggle" | "onRemove">) {
  return (
    <li className="flex items-center gap-1">
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        data-testid={`flashcards-tile-${item.id}`}
        onClick={() => onToggle(item.name)}
        className="box-border flex min-h-9.5 min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-md border-0 bg-ink-50 px-2.5 py-1 text-left font-sans text-md text-text hover:bg-ink-100"
      >
        <CheckBox checked={on} />
        <span className="min-w-0 flex-1 truncate" title={item.name}>{item.name}</span>{" "}
        {suggested && (
          <span className="inline-flex h-4.5 shrink-0 items-center rounded-full bg-sap-100 px-1.75 text-xs font-semibold text-sap-700">Suggested</span>
        )}
        <span className="shrink-0 text-right text-sm text-ink-500">{cardsLabel(item.cards, item.due)}</span>
      </button>
      {item.custom && (
        <button type="button" aria-label={`Remove ${item.name}`} onClick={() => onRemove(item.name)}
          className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-sm border-0 bg-transparent text-ink-500 hover:bg-ink-100">
          <Icon name="x" size={12} />
        </button>
      )}
    </li>
  );
}
