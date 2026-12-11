"use client";
/**
 * The pieces of the Flashcards setup dialog (design board "ModalCards"): the
 * describe field, the concepts grouped by unit, the saved sets as chips, and
 * the "This session" panel. Presentational: the dialog
 * (CardsSetupDialog.tsx) owns the draft and hands each piece what it shows
 * and the actions it may dispatch.
 */
import React from "react";
import { Button } from "@/components/ui/Button";
import { CheckBox } from "@/components/ui/Menu";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Switch } from "@/components/ui/Switch";
import { SET_NAME_MAX } from "@/lib/flashcardSetsApi";
import { cn } from "@/lib/cn";
import { HERO_PRACTICE_NOTE } from "../../flashcards/flashcardsCopy";
import {
  PER_CONCEPT,
  columnCheck,
  hasName,
  plural,
  setLimitNote,
  type Draft,
  type MapColumn,
  type MapItem,
  type PerConcept,
  type SaveState,
} from "../../flashcards/home/flashcardsModel";
import { RoadmapRing } from "../RoadmapParts";
import { newCardsNote, type PickSummary } from "./cardsModel";

export const LABEL = "text-sm font-semibold text-text-muted";
const LINK = "cursor-pointer border-0 bg-transparent p-0 text-sm font-semibold text-accent underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:text-text-muted disabled:no-underline";

/** A row's second line. New copy: cards waiting are "to review". */
export const rowMeta = (cards: number, waiting: number): string =>
  (!cards ? "No cards yet" : waiting ? `${plural(cards, "card")} · ${waiting} to review` : plural(cards, "card"));

function SectionHead({ label, aside, id }: { label: string; aside?: React.ReactNode; id?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <span id={id} className={LABEL}>{label}</span>
      {aside && <span className="text-sm text-text-muted">{aside}</span>}
    </div>
  );
}

// ── describe a set ───────────────────────────────────────────────────────────

export function DescribeField({ text, onText, ready, sorting, canSort, maxLength, onSubmit, examples, note, inputRef }: {
  text: string;
  onText: (text: string) => void;
  ready: boolean;
  sorting: boolean;
  canSort: boolean;
  maxLength: number;
  onSubmit: () => void;
  examples: string[];
  /** What the last sort did, or why it went nowhere. */
  note: string;
  inputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const tryIt = (example: string) => {
    onText(example);
    inputRef.current?.focus();
  };
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-label="Describe a set">
      <SectionHead label="What do you want to practice?" aside="Sapling ticks the concepts for you" />
      <form className="flex gap-2" onSubmit={e => { e.preventDefault(); onSubmit(); }}>
        <input
          ref={inputRef}
          type="text"
          className="h-10 w-full min-w-0 rounded-sm border border-border-strong bg-bg-input px-3 text-md text-text placeholder:text-text-muted disabled:cursor-not-allowed"
          aria-label="Describe a set"
          placeholder={canSort ? "Describe it, like: everything on lists I keep missing" : "Nothing to sort yet: this needs a course with concepts"}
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
              className="h-7 cursor-pointer rounded-full border border-border-strong bg-bg-panel px-2.5 text-sm text-text-dim hover:bg-bg-subtle">
              {example}
            </button>
          ))}
        </div>
      )}
      <p className="m-0 min-h-4 text-sm text-text-dim" role="status" data-testid="study-setup-cards-note">{note}</p>
    </section>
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
        className="flex min-h-9.5 w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-md border-0 bg-bg-subtle px-2.5 py-1 text-left text-md text-text hover:bg-bg-soft"
      >
        <CheckBox checked={on} />
        {item.status
          ? <RoadmapRing concept={{ st: item.status, m: item.m ?? 0 }} small check={false} />
          : <span aria-hidden="true" className="size-4.5 shrink-0" />}
        <span className="min-w-0 flex-1 truncate">{item.name}</span>
        <span className="shrink-0 text-sm text-text-muted">{rowMeta(item.cards, item.due)}</span>
      </button>
      {item.custom && (
        <button type="button" aria-label={`Remove ${item.name}`} onClick={() => onRemove(item.name)}
          className="grid size-7 shrink-0 cursor-pointer place-items-center rounded-sm border-0 bg-transparent text-text-muted hover:bg-bg-soft">
          <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" /></svg>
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
        className="flex cursor-pointer items-center gap-2 border-0 bg-transparent px-0.5 py-0.5 text-left text-sm font-semibold text-text-dim"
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
  return (
    <section className="flex min-w-0 flex-col gap-2" aria-labelledby="study-setup-cards-concepts">
      <SectionHead
        id="study-setup-cards-concepts"
        label="Concepts"
        aside={every.length > 0 && (
          <>
            <button type="button" className={LINK} onClick={() => onMany(every, true)}>Select all</button>
            {" · "}
            <button type="button" className={LINK} onClick={() => onMany(every, false)} disabled={!selected.length}>Clear</button>
          </>
        )}
      />
      {empty}
      <div className="flex flex-col gap-2.5">
        {columns.map(col => (
          <ConceptGroup key={col.label} col={col} selected={selected} onToggle={onToggle} onMany={onMany} onRemove={onRemove} />
        ))}
      </div>
    </section>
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
    <section className="flex min-w-0 flex-col gap-2" aria-labelledby="study-setup-cards-sets">
      <SectionHead id="study-setup-cards-sets" label="Your sets" />
      <div className="flex flex-wrap gap-1.5">
        {chips.map(chip => (
          <button
            key={chip.id}
            type="button"
            aria-pressed={chip.pressed}
            title={chip.tag ? `For ${chip.tag}` : undefined}
            onClick={chip.onPick}
            data-testid={`study-setup-cards-set-${chip.id}`}
            className={cn(
              "inline-flex h-8.5 cursor-pointer items-center gap-1.5 rounded-full border border-border-strong bg-bg-panel px-3 text-md text-text hover:bg-bg-subtle",
              chip.pressed && "border-accent bg-accent-soft font-semibold inset-ring inset-ring-accent",
            )}
          >
            {chip.label}
          </button>
        ))}
      </div>
    </section>
  );
}

// ── this session ─────────────────────────────────────────────────────────────

/** The house SegmentedControl, drawn as the board's track of pills. */
const TRACK = cn(
  "[&_[role=radiogroup]]:flex-nowrap [&_[role=radiogroup]]:gap-0.5 [&_[role=radiogroup]]:rounded-sm [&_[role=radiogroup]]:bg-bg-subtle [&_[role=radiogroup]]:p-0.5",
  "[&_[role=radio]]:mr-0 [&_[role=radio]]:h-7.5 [&_[role=radio]]:flex-1 [&_[role=radio]]:rounded-sm [&_[role=radio]]:border-0 [&_[role=radio]]:px-2.5 [&_[role=radio]]:py-0 [&_[role=radio]]:font-sans [&_[role=radio]]:text-md [&_[role=radio]]:normal-case",
  "[&_[role=radio][aria-checked=true]]:bg-bg-panel [&_[role=radio][aria-checked=true]]:font-semibold [&_[role=radio][aria-checked=true]]:shadow-sm",
);

function OptionRow({ label, note, children }: { label: string; note?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-10 items-center justify-between gap-3">
      <span className="flex flex-col gap-0.5">
        <span className="text-md">{label}</span>
        {note && <span className="text-sm text-text-muted">{note}</span>}
      </span>
      {children}
    </div>
  );
}

export function SessionPanel({ draft, summary, showDue, save, saving, over, onOption, onName, onSave }: {
  draft: Draft;
  summary: PickSummary;
  /** Due dates are tracked: "Only what's due" is offered. */
  showDue: boolean;
  save: SaveState;
  saving: boolean;
  /** Concepts over what one set may hold. */
  over: number;
  onOption: (patch: Partial<Pick<Draft, "onlyDue" | "shuffle" | "perConcept">>) => void;
  onName: (value: string) => void;
  onSave: (mode: "create" | "update") => void;
}) {
  const willGenerate = summary.fresh > 0;
  const saveNote = over ? setLimitNote(over) : !draft.name.trim() && draft.selected.length ? "Name it to save it as a set." : "";
  return (
    <aside className="flex min-w-0 shrink grow basis-70 flex-col gap-3" aria-label="This session">
      <div className="flex min-w-0 flex-col gap-3.5 rounded-lg bg-bg-inset p-4.5">
        <span className={LABEL}>This session</span>
        <span className="font-serif text-2xl" data-testid="study-setup-cards-total">{plural(summary.cards + summary.fresh, "card")}</span>
        <span className="-mt-2 text-md text-text-dim">From {plural(summary.names.length, "concept")}</span>
        <div className="flex flex-col gap-0.5 border-t border-border pt-2.5">
          {showDue && (
            <OptionRow label="Only what's due" note={`${summary.waiting} to review across your pick`}>
              <Switch checked={draft.onlyDue} onChange={v => onOption({ onlyDue: v })} label="Only what's due" />
            </OptionRow>
          )}
          <OptionRow label="Shuffle">
            <Switch checked={draft.shuffle} onChange={v => onOption({ shuffle: v })} label="Shuffle" />
          </OptionRow>
          <div className="flex flex-col gap-2 pt-1.5 pb-0.5">
            <span className="flex flex-col gap-0.5">
              <span className="text-md" id="study-setup-cards-per">New cards per concept</span>
              <span className="text-sm text-text-muted">{newCardsNote(summary)}</span>
            </span>
            <div className={TRACK}>
              <SegmentedControl<PerConcept>
                labelledBy="study-setup-cards-per"
                options={PER_CONCEPT.map(n => ({ value: n, label: String(n), disabled: !willGenerate }))}
                value={draft.perConcept}
                onChange={v => onOption({ perConcept: v })}
              />
            </div>
          </div>
        </div>
        <form className="flex flex-col gap-2 border-t border-border pt-3" onSubmit={e => { e.preventDefault(); if (save.enabled && !saving) onSave(save.mode); }}>
          <label className={LABEL} htmlFor="study-setup-cards-name">Set name</label>
          <input
            id="study-setup-cards-name"
            type="text"
            className="h-10 w-full rounded-sm border border-border-strong bg-bg-input px-3 text-md text-text placeholder:text-text-muted"
            placeholder="Name this set (optional)"
            value={draft.name}
            maxLength={SET_NAME_MAX}
            autoComplete="off"
            onChange={e => onName(e.target.value)}
          />
          <span className="flex flex-wrap gap-x-3 gap-y-1">
            <button type="submit" className={LINK} disabled={!save.enabled || saving}>
              {save.label === "Update set" ? "Update set" : "Save as a set"}
            </button>
            {save.canSaveAsNew && (
              <button type="button" className={LINK} disabled={saving} onClick={() => onSave("create")}>Save as new</button>
            )}
          </span>
          {saveNote && <span className="text-sm text-text-muted">{saveNote}</span>}
        </form>
      </div>
      <p className="m-0 px-1 text-sm text-text-muted">{HERO_PRACTICE_NOTE}</p>
    </aside>
  );
}

// ── the footer ───────────────────────────────────────────────────────────────

/** The footer: what Start will do (a live region, there from the first
 *  render), Cancel, "Save for next time" and the primary Start, last. */
export function Footer({ line, onCancel, onSaveSettings, onStart }: {
  line: string;
  onCancel: () => void;
  /** Absent: nothing can be kept yet. */
  onSaveSettings?: () => void;
  /** Absent: nothing can start (the line says why). */
  onStart?: () => void;
}) {
  return (
    <footer className="flex flex-wrap items-center gap-3 border-t border-border bg-bg px-5.5 py-3.5">
      <span aria-live="polite" className="min-w-50 flex-1 text-md text-text-dim" data-testid="study-setup-cards-foot">{line}</span>
      <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      <Button onClick={onSaveSettings} disabled={!onSaveSettings} data-testid="study-setup-cards-save">Save for next time</Button>
      <Button variant="primary" size="lg" onClick={onStart} disabled={!onStart} data-testid="study-setup-cards-start">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M8 5l11 7-11 7z" /></svg>
        Start flashcards
      </Button>
    </footer>
  );
}
