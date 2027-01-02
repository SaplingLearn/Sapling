"use client";
/**
 * The card of one part of a note's chart: a bar, a dot, a slice, the line, the
 * title or an axis. It opens beside the part that was clicked, holds what that
 * part says and its colour, and the chart follows as it is changed. It is drawn
 * in the page, not over it, so it scrolls with the chart and under the toolbar.
 */
import React from "react";

import {
  ROW_NOUN, colorAll, isEditing, readPart, removePart, writePart, type ChartPart, type PartChange,
} from "@/lib/notes/chartParts";
import { COLORS } from "@/lib/notes/charts";
import { drawGraph } from "@/lib/notes/useNoteGraphs";
import { useLatest } from "@/lib/notes/useLatest";
import { cn } from "@/lib/cn";
import { Icon } from "../Icon";
import { Popover, PopoverAnchor, PopoverContent } from "../ui/Popover";
import { fieldClass } from "../ui/field";

interface Open {
  blk: HTMLElement;
  part: ChartPart;
  /** Opened from the row's colour: the row itself holds the rest. */
  colorOnly: boolean;
  /** What to go back to, drawn again since or not. */
  from: () => HTMLElement | null;
  anchor: { current: { getBoundingClientRect: () => DOMRect; contextElement: Element } };
  side: "left" | "right" | "bottom";
}

/**
 * Where the card holds on: the part's place on its drawing, wherever that has
 * scrolled to. Not the part itself, which is drawn again as it is changed, and
 * would pull the card about as its value is typed.
 */
function holdOn(at: Element): Open["anchor"] {
  const on = at.closest("svg") ?? at;
  const [part, was] = [at.getBoundingClientRect(), on.getBoundingClientRect()];
  const getBoundingClientRect = () => {
    const now = on.getBoundingClientRect();
    return new DOMRect(part.x - was.x + now.x, part.y - was.y + now.y, part.width, part.height);
  };
  return { current: { getBoundingClientRect, contextElement: on } };
}

/** The card's width (`w-60`) and its gap from the part. */
const TAKES = 250;

/** Beside the part: on the side with room for it, and off the rest of a pie. */
function sideOf(key: string, at: Element): Open["side"] {
  if (["title", "x", "y"].includes(key)) return "bottom";
  const rect = at.getBoundingClientRect();
  const all = at.closest("svg")?.getBoundingClientRect();
  if (at.matches("path.ch-hit") && all && rect.left + rect.right < all.left + all.right) return "left";
  const note = at.closest("[data-notes]")?.getBoundingClientRect();
  return note && rect.right + TAKES > note.right ? "left" : "right";
}

export interface ChartCardState {
  open: Open | null;
  show: (blk: HTMLElement, key: string, at: Element) => void;
  /** The chart is changed by dragging it while the card is open. */
  follow: (blk: HTMLElement, stage: "start" | "move" | "end") => void;
  change: (change: PartChange) => void;
  colorAll: () => void;
  remove: () => void;
  close: () => void;
}

export function useChartCard(input: {
  readOnly: boolean;
  onChange: () => void;
  track: (blk: HTMLElement) => () => void;
}): ChartCardState {
  const latest = useLatest(input);
  const [open, setOpen] = React.useState<Open | null>(null);
  /** Ends the undo step that opening the card began. */
  const commit = React.useRef<(() => void) | null>(null);

  const close = React.useCallback(() => {
    commit.current?.();
    commit.current = null;
    setOpen(null);
  }, []);

  const show = React.useCallback((blk: HTMLElement, key: string, at: Element) => {
    const part = readPart(blk, key);
    if (!part || latest.current.readOnly || !isEditing(blk)) return;
    commit.current?.();
    commit.current = latest.current.track(blk);
    const colorOnly = at.classList.contains("ch-dot");
    const from = () => (colorOnly ? at as HTMLElement : blk.querySelector<HTMLElement>(`[data-key="${key}"]`));
    setOpen({ blk, part, colorOnly, from, anchor: holdOn(at), side: sideOf(key, at) });
  }, [latest]);

  const follow = React.useCallback((blk: HTMLElement, stage: "start" | "move" | "end") => {
    if (open?.blk !== blk) return;
    // The drag is an undo step of its own, between two of the card's.
    if (stage === "start") { commit.current?.(); commit.current = null; }
    if (stage === "end") commit.current = latest.current.track(blk);
    const part = readPart(blk, open.part.key);
    if (part) setOpen(was => was && { ...was, part });
  }, [open, latest]);

  /** Change the chart, and show in the card what it became. */
  const edit = React.useCallback((run: (blk: HTMLElement, part: ChartPart) => void) => {
    if (!open?.blk.isConnected) return;
    run(open.blk, open.part);
    drawGraph(open.blk);
    latest.current.onChange();
    const part = readPart(open.blk, open.part.key);
    setOpen(was => was && part && { ...was, part });
  }, [open, latest]);

  return {
    open, show, close, follow,
    change: change => edit((blk, part) => writePart(blk, part.key, change)),
    colorAll: () => edit((blk, part) => colorAll(blk, part.color)),
    remove: () => {
      edit((blk, part) => removePart(blk, part.key));
      close();
    },
  };
}

const TITLES: Record<string, string> = {
  title: "Chart title", x: "Horizontal axis", y: "Vertical axis", line: "Line color",
};

function Field({ label, value, onChange, numeric, placeholder }: {
  label: string; value: string; onChange: (v: string) => void; numeric?: boolean; placeholder?: string;
}) {
  return (
    <label className="flex flex-col gap-1 min-w-0 flex-1 text-sm font-semibold text-text-muted">
      <span className="truncate">{label}</span>
      <input
        type="text"
        inputMode={numeric ? "decimal" : undefined}
        value={value}
        placeholder={placeholder}
        onChange={e => onChange(e.target.value)}
        className={cn(fieldClass, "font-normal text-text")}
      />
    </label>
  );
}

function Swatches({ color, onPick }: { color: string; onPick: (c: string) => void }) {
  return (
    <div role="group" aria-label="Color" className="grid grid-cols-5 gap-1.5">
      {COLORS.map(c => (
        <button
          key={c.name}
          type="button"
          title={c.name}
          aria-label={c.name}
          aria-pressed={c.value === color}
          onClick={() => onPick(c.value)}
          className="grid place-items-center h-8 rounded-sm border-0 cursor-pointer text-text-on-fill hover:opacity-85"
          style={{ background: c.value }}
        >
          {c.value === color && <Icon name="check" size={14} />}
        </button>
      ))}
    </div>
  );
}

/** What a row says: a dot's name and place, or a bar's label and value. */
function RowFields({ part, blk, change }: { part: ChartPart; blk: HTMLElement; change: ChartCardState["change"] }) {
  if (part.kind !== "scatter") {
    return (
      <div className="flex gap-2">
        <Field label="Label" value={part.label} onChange={label => change({ label })} />
        <div className="w-20 flex">
          <Field label="Value" numeric value={part.value} onChange={value => change({ value })} />
        </div>
      </div>
    );
  }
  return (
    <>
      <Field label="Label" value={part.name} placeholder="Optional" onChange={name => change({ name })} />
      <div className="flex gap-2">
        <Field label={blk.dataset.x || "x"} numeric value={part.label} onChange={label => change({ label })} />
        <Field label={blk.dataset.y || "y"} numeric value={part.value} onChange={value => change({ value })} />
      </div>
    </>
  );
}

export function ChartCard({ card }: { card: ChartCardState }) {
  const { open, change, close } = card;
  /** A press elsewhere has already moved the focus where it was wanted. */
  const pressedOutside = React.useRef(false);
  const [layer, setLayer] = React.useState<HTMLElement | null>(null);
  const ref = React.useRef<HTMLDivElement>(null);
  if (!open) return null;

  const { part, colorOnly, blk } = open;
  const isRow = part.key.startsWith("row-");
  const isName = !isRow && part.key !== "line";
  const noun = ROW_NOUN[part.kind];
  const title = TITLES[part.key] ?? `${noun[0].toUpperCase()}${noun.slice(1)}`;
  const quiet = "h-8 px-2 rounded-sm border-0 bg-transparent text-md cursor-pointer hover:bg-bg-soft";

  return (
    // Transformed, so that what is fixed in it is placed, and cut off, with the page.
    <div ref={setLayer} className="absolute inset-0 z-10 pointer-events-none transform-gpu">
    {layer && <Popover key={part.key} open onOpenChange={next => { if (!next) close(); }}>
      <PopoverAnchor virtualRef={open.anchor} />
      <PopoverContent
        ref={ref}
        container={layer}
        label={title}
        width="w-60"
        className="pointer-events-auto scroll-my-4"
        side={open.side}
        align={isName ? "center" : "start"}
        avoidCollisions={false}
        // Once it has its place: bring all of it into view.
        onOpenAutoFocus={() => requestAnimationFrame(() => ref.current?.scrollIntoView?.({ block: "nearest" }))}
        onKeyDown={e => {
          if (e.key !== "Enter" || (e.target as HTMLElement).tagName !== "INPUT") return;
          e.preventDefault();
          close();
        }}
        onInteractOutside={() => { pressedOutside.current = true; }}
        onCloseAutoFocus={e => {
          e.preventDefault();
          if (!pressedOutside.current) open.from()?.focus({ preventScroll: true });
          pressedOutside.current = false;
        }}
      >
        {isName && <Field label={title} value={part.label} onChange={label => change({ label })} />}
        {isRow && !colorOnly && <RowFields part={part} blk={blk} change={change} />}
        {!isName && <Swatches color={part.color} onPick={color => change({ color })} />}
        {isRow && (
          <div className="flex justify-between -mx-1 -mb-1">
            {part.kind !== "pie" && !part.shared ? (
              <button type="button" className={cn(quiet, "text-text-dim")} onClick={card.colorAll}>
                Color all {noun}s
              </button>
            ) : <span />}
            {!colorOnly && (
              <button type="button" className={cn(quiet, "text-err")} onClick={card.remove}>Delete</button>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>}
    </div>
  );
}
