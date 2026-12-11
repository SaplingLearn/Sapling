"use client";
/**
 * The picked tool's settings on the Study hub's bar (design "Tool bar
 * settings v3"): two labelled rows of tiles, drawn by the quiz home's Start
 * card recipe (quizV2/launcher/ChoiceTiles.tsx: a picture square that fills
 * forest green when picked, the words beside or under it).
 *
 * Every row has a fixed height, whatever the tool and however many tiles, so
 * the bar is one rectangle that never changes size when the pick moves: the
 * first row's tiles are tall (a picture, a label, a muted line), the second's
 * small (a number or a word over a muted line), and a row the tool fills with
 * a sentence (a note) keeps the same height. A row still being read draws
 * empty tiles at that height.
 *
 * Each row of tiles is a radio group: arrow keys move the choice and the
 * focus, as in any radio group; only the picked tile is in the tab order.
 */
import React from "react";
import { cn } from "@/lib/cn";
import type { ToolChoice, ToolField, ToolNote } from "./setup/types";

type Row = "first" | "second";

const ROW_HEIGHT: Record<Row, string> = { first: "h-13.5", second: "h-9" };
/** Placeholders while a row is being read: as many as the quiz's lengths. */
const LOADING_TILES = 3;

/** The row's label, and what goes under it. */
function Labelled({ label, labelId, children }: { label: string; labelId: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col">
      <span id={labelId} className="truncate text-xs font-semibold text-text-muted">{label}</span>
      {children}
    </div>
  );
}

function Note({ field, row }: { field: ToolNote; row: Row }) {
  const labelId = React.useId();
  return (
    <Labelled label={field.label} labelId={labelId}>
      <p aria-labelledby={labelId} data-testid={`study-tool-note-${field.key}`}
        className={cn(ROW_HEIGHT[row], "m-0 box-border flex items-center rounded-md border border-dashed border-border-strong px-2.5 text-sm text-text-muted")}>
        <span className="line-clamp-2">{field.note}</span>
      </p>
    </Labelled>
  );
}

/** One tile's insides: the picture, then the words. Five or more tiles in the
 *  first row stack the picture over the label so they fit across. */
function TileBody({ choice, on, row, stacked }: { choice: ToolChoice; on: boolean; row: Row; stacked: boolean }) {
  const Icon = choice.icon;
  return (
    <>
      {Icon && (
        <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center rounded-sm transition-colors",
          stacked ? "size-5" : "size-6.5", on ? "bg-brand-forest text-white" : "bg-bg-soft text-text-dim")}>
          <Icon size={stacked ? 12 : 14} strokeWidth={2} />
        </span>
      )}
      <span className={cn("flex min-w-0 flex-col", (stacked || row === "second") && "items-center")}>
        <span className={cn("font-semibold text-text",
          stacked ? "line-clamp-2 text-2xs leading-tight" : row === "second" ? "text-md leading-tight tabular-nums" : "truncate text-sm")}>
          {choice.label}
        </span>
        {choice.sub && (
          <span className={cn("text-text-muted", row === "second" ? "text-2xs leading-tight" : "truncate text-xs leading-snug")}>{choice.sub}</span>
        )}
      </span>
    </>
  );
}

function Tiles<S>({ field, row, settings, onChange }: { field: ToolField<S>; row: Row; settings: S; onChange: (next: S) => void }) {
  const labelId = React.useId();
  const refs = React.useRef<(HTMLButtonElement | null)[]>([]);
  const choices = field.choices;
  const count = choices?.length ?? LOADING_TILES;
  const grid = { gridTemplateColumns: `repeat(${count}, minmax(0, 1fr))` };
  if (!choices) {
    return (
      <Labelled label={field.label} labelId={labelId}>
        <div aria-hidden="true" className={cn(ROW_HEIGHT[row], "grid gap-2")} style={grid} data-testid={`study-tool-row-${field.key}-loading`}>
          {Array.from({ length: count }, (_, i) => <span key={i} className="animate-pulse rounded-md border border-border bg-bg-panel" />)}
        </div>
      </Labelled>
    );
  }
  const at = choices.findIndex(c => c.key === field.value);
  const stacked = row === "first" && choices.length > 3;
  const choose = (i: number) => onChange(field.pick(settings, choices[i].key));
  const onKeyDown = (e: React.KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = ((at < 0 ? 0 : at) + step + choices.length) % choices.length;
    choose(next);
    refs.current[next]?.focus();
  };
  return (
    <Labelled label={field.label} labelId={labelId}>
      <div role="radiogroup" aria-labelledby={labelId} onKeyDown={onKeyDown} className={cn(ROW_HEIGHT[row], "grid gap-2")} style={grid}
        data-testid={`study-tool-row-${field.key}`}>
        {choices.map((choice, i) => {
          const on = i === at;
          return (
            <button key={choice.key} ref={el => { refs.current[i] = el; }} type="button" role="radio" aria-checked={on}
              // With none picked (a mix set under More options) the first tile takes the tab stop.
              aria-label={choice.sub ? `${choice.label} ${choice.sub}` : undefined}
              tabIndex={on || (at < 0 && i === 0) ? 0 : -1} onClick={() => choose(i)} data-testid={`study-tool-choice-${field.key}-${choice.key}`}
              className={cn("box-border flex h-full min-w-0 cursor-pointer rounded-md border text-left transition-colors duration-(--dur-fast)",
                "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
                stacked ? "flex-col items-center justify-center gap-0.5 px-1 py-1 text-center"
                  : row === "first" ? "items-center gap-2 px-2 py-1" : "flex-col items-center justify-center px-1 text-center",
                on ? "border-brand-forest bg-sap-50" : "border-border bg-bg-panel hover:border-border-strong hover:bg-bg-soft")}>
              <TileBody choice={choice} on={on} row={row} stacked={stacked} />
            </button>
          );
        })}
      </div>
    </Labelled>
  );
}

function Field<S>({ field, row, settings, onChange }: { field: ToolField<S> | ToolNote; row: Row; settings: S; onChange: (next: S) => void }) {
  return field.kind === "note"
    ? <Note field={field} row={row} />
    : <Tiles field={field} row={row} settings={settings} onChange={onChange} />;
}

/** How much of the second row a field takes: its tile count (a note, one). */
const weight = (field: ToolField<unknown> | ToolNote) => (field.kind === "choice" ? field.choices?.length ?? LOADING_TILES : 1);

export function ToolBarRows<S>({ first, second, settings, onChange }: {
  first: ToolField<S> | ToolNote;
  second: (ToolField<S> | ToolNote)[];
  settings: S;
  onChange: (next: S) => void;
}) {
  const columns = second.map(f => `minmax(0, ${weight(f as ToolField<unknown> | ToolNote)}fr)`).join(" ");
  return (
    <>
      <Field field={first} row="first" settings={settings} onChange={onChange} />
      {second.length > 0 && (
        <div className="grid gap-2" style={{ gridTemplateColumns: columns }}>
          {second.map(f => <Field key={f.key} field={f} row="second" settings={settings} onChange={onChange} />)}
        </div>
      )}
    </>
  );
}
