"use client";
/**
 * The pieces of the Study hub's Flashcard options dialog (design "More
 * options" 4b): what to practise (described, then sorted), the concepts by
 * unit, the saved sets, the set's name, and the footer. Presentational: the
 * form (CardsSetupForm.tsx) owns the draft and hands each piece what it shows
 * and the actions it may dispatch.
 *
 * A picked concept, unit or set is drawn as the hub bar's picked tile
 * (study/ToolBarRows.tsx): the forest border on the palest sap.
 */
import React from "react";
import { Play, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { CheckBox } from "@/components/ui/Menu";
import { SET_NAME_MAX } from "@/lib/flashcardSetsApi";
import { cn } from "@/lib/cn";
import { SetupFooter } from "./SetupDialogFrame";
import { columnCheck, hasName, plural, type MapColumn, type MapItem, type SaveState } from "../../flashcards/home/flashcardsModel";

const LABEL = "text-md font-semibold text-text";
const HINT = "text-sm text-text-muted";
const LINK = "cursor-pointer rounded-xs border-0 bg-transparent p-0 text-sm font-semibold text-accent underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:text-text-muted disabled:no-underline";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const INPUT = "h-10 w-full min-w-0 rounded-sm border border-border-strong bg-bg-input px-3 text-md text-text placeholder:text-text-muted focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:cursor-not-allowed";
/** The hub bar's tile, unpicked and picked. */
const TILE = "border border-border bg-bg-panel hover:border-border-strong hover:bg-bg-soft";
const TILE_ON = "border-brand-forest bg-sap-50 hover:border-brand-forest hover:bg-sap-50";

/** A concept row's second line: its cards and the ones waiting for review. */
export const rowMeta = (cards: number, waiting: number): string =>
  (!cards ? "No cards yet" : waiting ? `${plural(cards, "card")} · ${waiting} to review` : plural(cards, "card"));

/** One field of the dialog: its label (and a hint or links beside it) over it. */
function Field({ label, labelId, aside, children }: { label: string; labelId: string; aside?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-labelledby={labelId}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 id={labelId} className={cn("m-0", LABEL)}>{label}</h3>
        {aside && <span className={HINT}>{aside}</span>}
      </div>
      {children}
    </section>
  );
}

// ── what to practise ─────────────────────────────────────────────────────────

export function DescribeField({ text, onText, ready, sorting, canSort, maxLength, onSubmit, examples, note, inputRef }: {
  text: string;
  onText: (text: string) => void;
  ready: boolean;
  sorting: boolean;
  canSort: boolean;
  maxLength: number;
  onSubmit: () => void;
  examples: string[];
  /** What the last sort ticked, or why it ticked nothing. */
  note: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const tryIt = (example: string) => {
    onText(example);
    inputRef.current?.focus();
  };
  return (
    <Field label="What do you want to practice?" labelId="study-setup-cards-describe" aside="Sapling ticks the concepts for you">
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); onSubmit(); }}>
        <input
          ref={inputRef}
          type="text"
          className={INPUT}
          aria-label="Describe a set"
          placeholder={canSort ? "Like: everything on lists I keep missing" : "Nothing to sort yet: this needs a course with concepts"}
          value={text}
          maxLength={maxLength}
          autoComplete="off"
          disabled={!canSort}
          onChange={e => onText(e.target.value)}
        />
        <Button type="submit" className="h-10 shrink-0" disabled={!ready}>{sorting ? "Sorting…" : "Sort it"}</Button>
      </form>
      {canSort && examples.length > 0 && (
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Examples">
          {examples.map(example => (
            <button key={example} type="button" onClick={() => tryIt(example)}
              className={cn("h-7 cursor-pointer rounded-full px-2.5 text-sm text-text-dim", TILE, FOCUS)}>
              {example}
            </button>
          ))}
        </div>
      )}
      <p className="m-0 min-h-4 text-sm text-text-dim" role="status" data-testid="study-setup-cards-note">{note}</p>
    </Field>
  );
}

// ── the concepts ─────────────────────────────────────────────────────────────

/** A box that is ticked, empty, or (a unit with part of it ticked) mixed. */
function TickBox({ state }: { state: "all" | "none" | "some" }) {
  if (state !== "some") return <CheckBox checked={state === "all"} />;
  return (
    <span aria-hidden="true" className="grid size-4 shrink-0 place-items-center rounded-xs border border-accent bg-accent">
      <span className="h-0.5 w-2 rounded-full bg-accent-fg" />
    </span>
  );
}

function ConceptRow({ item, on, onToggle, onRemove }: {
  item: MapItem;
  on: boolean;
  onToggle: (name: string) => void;
  onRemove: (name: string) => void;
}) {
  return (
    <li className="flex items-center gap-1">
      <button
        type="button"
        role="checkbox"
        aria-checked={on}
        onClick={() => onToggle(item.name)}
        data-testid={`study-setup-cards-concept-${item.id}`}
        className={cn("flex min-h-9.5 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-1 text-left text-md text-text transition-colors", FOCUS, on ? TILE_ON : TILE)}
      >
        <CheckBox checked={on} />
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
        <span className="shrink-0 text-sm text-text-muted">{rowMeta(item.cards, item.due)}</span>
      </button>
      {item.custom && (
        <button type="button" aria-label={`Remove ${item.name}`} onClick={() => onRemove(item.name)}
          className={cn("grid size-7 shrink-0 cursor-pointer place-items-center rounded-sm border-0 bg-transparent text-text-muted hover:bg-bg-soft", FOCUS)}>
          <X size={12} strokeWidth={2} aria-hidden="true" />
        </button>
      )}
    </li>
  );
}

function ConceptGroup({ col, selected, onToggle, onMany, onRemove }: {
  col: MapColumn;
  selected: string[];
  onToggle: (name: string) => void;
  onMany: (names: string[], on: boolean) => void;
  onRemove: (name: string) => void;
}) {
  const { ticked, state } = columnCheck(selected, col.items);
  return (
    <div className="flex flex-col gap-1">
      <button
        type="button"
        role="checkbox"
        aria-checked={state === "some" ? "mixed" : state === "all"}
        aria-label={`Select all of ${col.label}`}
        onClick={() => onMany(col.items.map(item => item.name), state !== "all")}
        className={cn("flex cursor-pointer items-center gap-2 rounded-xs border-0 bg-transparent px-0.5 py-0.5 text-left text-sm font-semibold text-text-dim", FOCUS)}
      >
        <TickBox state={state} />
        <span className="min-w-0 flex-1 truncate">{col.label}</span>
        <span className="font-code text-xs font-normal text-text-muted">{ticked}/{col.items.length}</span>
      </button>
      <ul className="m-0 flex list-none flex-col gap-1 p-0">
        {col.items.map(item => (
          <ConceptRow key={item.id} item={item} on={hasName(selected, item.name)} onToggle={onToggle} onRemove={onRemove} />
        ))}
      </ul>
    </div>
  );
}

export function ConceptGroups({ columns, selected, onToggle, onMany, onRemove, empty }: {
  columns: MapColumn[];
  selected: string[];
  onToggle: (name: string) => void;
  onMany: (names: string[], on: boolean) => void;
  onRemove: (name: string) => void;
  /** Said when the course has no concepts yet. */
  empty: React.ReactNode;
}) {
  const every = columns.flatMap(col => col.items.map(item => item.name));
  const picked = every.filter(name => hasName(selected, name)).length;
  return (
    <Field
      label="Concepts"
      labelId="study-setup-cards-concepts"
      aside={every.length > 0 && (
        <span className="inline-flex items-baseline gap-2">
          <span data-testid="study-setup-cards-picked">{picked} of {every.length} picked</span>
          <span aria-hidden="true">·</span>
          <button type="button" className={LINK} onClick={() => onMany(every, true)} disabled={picked === every.length}>Select all</button>
          <button type="button" className={LINK} onClick={() => onMany(every, false)} disabled={!selected.length}>Clear</button>
        </span>
      )}
    >
      {empty}
      <div className="flex flex-col gap-2.5">
        {columns.map(col => (
          <ConceptGroup key={col.label} col={col} selected={selected} onToggle={onToggle} onMany={onMany} onRemove={onRemove} />
        ))}
      </div>
    </Field>
  );
}

// ── saved sets ───────────────────────────────────────────────────────────────

export interface SetChip {
  id: string;
  label: string;
  /** The exam the set is for, when it is. */
  tag: string | null;
  pressed: boolean;
  onPick: () => void;
}

export function SetChips({ chips }: { chips: SetChip[] }) {
  if (!chips.length) return null;
  return (
    <Field label="Your sets" labelId="study-setup-cards-sets" aside="Load one to review it or change it">
      <div className="flex flex-wrap gap-1.5">
        {chips.map(chip => (
          <button
            key={chip.id}
            type="button"
            aria-pressed={chip.pressed}
            title={chip.tag ? `For ${chip.tag}` : undefined}
            onClick={chip.onPick}
            data-testid={`study-setup-cards-set-${chip.id}`}
            className={cn("inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-full px-3 text-md text-text transition-colors", FOCUS,
              chip.pressed ? cn(TILE_ON, "font-semibold") : TILE)}
          >
            {chip.label}
          </button>
        ))}
      </div>
    </Field>
  );
}

// ── the set's name ───────────────────────────────────────────────────────────

/** What the line under the name says. */
export function setNameNote(input: { name: string; picked: number; overNote: string }): string {
  if (input.overNote) return input.overNote;
  if (!input.picked) return "";
  return input.name.trim() ? "Saved sets show on the Flashcards page and here." : "Name it to save it as a set.";
}

export function SetNameField({ name, onName, save, saving, note, onSave }: {
  name: string;
  onName: (value: string) => void;
  save: SaveState;
  saving: boolean;
  note: string;
  onSave: (mode: "create" | "update") => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label className={LABEL} htmlFor="study-setup-cards-name">Set name</label>
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); if (save.enabled && !saving) onSave(save.mode); }}>
        <input
          id="study-setup-cards-name"
          type="text"
          className={cn(INPUT, "flex-1 basis-50")}
          placeholder="Name this set (optional)"
          value={name}
          maxLength={SET_NAME_MAX}
          autoComplete="off"
          onChange={e => onName(e.target.value)}
        />
        <Button type="submit" className="h-10 shrink-0" disabled={!save.enabled || saving}>
          {save.label === "Update set" ? "Update set" : "Save as a set"}
        </Button>
        {save.canSaveAsNew && (
          <Button variant="ghost" className="h-10 shrink-0" disabled={saving} onClick={() => onSave("create")}>Save as new</Button>
        )}
      </form>
      <p className="m-0 min-h-4 text-sm text-text-muted" data-testid="study-setup-cards-name-note">{note}</p>
    </div>
  );
}

// ── the footer ───────────────────────────────────────────────────────────────

/** The footer: what Start will do, or why it cannot (a live region, there
 *  from the first render), Cancel, "Save for next time" and the primary
 *  Start, last. */
export function Footer({ line, problem = false, onCancel, onSaveSettings, onStart }: {
  line: string;
  /** The line says why nothing can start. */
  problem?: boolean;
  onCancel: () => void;
  /** Absent: nothing can be kept yet. */
  onSaveSettings?: () => void;
  /** Absent: nothing can start (the line says why). */
  onStart?: () => void;
}) {
  return (
    <SetupFooter note={
      <span aria-live="polite" data-testid="study-setup-cards-foot" className={cn("text-md", problem ? "text-warn" : "text-text-dim")}>{line}</span>
    }>
      <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button onClick={onSaveSettings} disabled={!onSaveSettings} data-testid="study-setup-cards-save">Save for next time</Button>
      <Button variant="primary" onClick={onStart} disabled={!onStart} data-testid="study-setup-cards-start">
        <Play size={14} strokeWidth={2} aria-hidden="true" />
        Start flashcards
      </Button>
    </SetupFooter>
  );
}
