"use client";
/**
 * One Study tools box for a way to practise: Quiz and Flashcards share it.
 *
 * Top to bottom: the header (glyph, the tool's name, its "All ..." link), a
 * title, one muted line, one tag, one row (a small label over a name, with
 * something at its end), then the actions, pinned to the bottom so two boxes
 * side by side line theirs up whatever the rows above hold.
 *
 * Presentational: what it says comes from ./tilesModel.ts, and every link is
 * handed to `onNavigate` (the hub's `nav.leaveTo`).
 */
import React from "react";
import { Chip } from "@/components/ui/Chip";
import { HandoffLink } from "@/components/ui/HandoffLink";
import { TOOL } from "../hubUi";
import { TileAction, TileBox, TileHeader, TileLink, type TileActionSpec } from "./tileParts";

export type ModeTileProps = {
  /** Glyph and tint from study/hubUi TOOL. */
  tool: "quiz" | "cards";
  /** "Practice quiz" */
  title: string;
  /** "7 concepts" */
  meta: string;
  tag?: { label: string; tone: "accent" | "info" } | null;
  row?: { label: string; name: string; trailing?: React.ReactNode; href?: string } | null;
  primary: { label: string; href: string };
  /** A link, or a button for what opens over the page (the Quiz box's Adjust). */
  secondary?: TileActionSpec | null;
  /** "All quizzes" */
  all: { label: string; href: string };
  /** The hub passes nav.leaveTo. */
  onNavigate: (href: string) => void;
};

const ROW = "flex items-center gap-2.5 border-t border-border pt-2.5 text-text no-underline";

/** The label over the name, and what trails them. A link when it leads somewhere. */
function TileRow({ row, onNavigate }: { row: NonNullable<ModeTileProps["row"]>; onNavigate: ModeTileProps["onNavigate"] }) {
  const inside = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-text-muted">{row.label}</span>
        <span className="block truncate text-md font-semibold" title={row.name}>{row.name}</span>
      </span>
      {row.trailing != null && <span className="flex shrink-0 items-baseline gap-2 text-sm font-semibold text-text-dim">{row.trailing}</span>}
    </>
  );
  if (!row.href) return <div data-testid="mode-tile-row" className={ROW}>{inside}</div>;
  return <HandoffLink variant="plain" href={row.href} onNavigate={onNavigate} testId="mode-tile-row" className={ROW}>{inside}</HandoffLink>;
}

export function ModeTile({ tool, title, meta, tag, row, primary, secondary, all, onNavigate }: ModeTileProps) {
  const headingId = React.useId();
  return (
    <TileBox labelledBy={headingId}>
      <TileHeader tool={tool} title={TOOL[tool].title} headingId={headingId}>
        <TileLink link={all} onNavigate={onNavigate} />
      </TileHeader>
      {/* The sans reads larger than the old serif at the same size, so one step down. */}
      <p className="h-sans m-0 mt-1 text-xl text-text">{title}</p>
      <p className="m-0 text-sm text-text-muted">{meta}</p>
      {tag && <div><Chip variant={tag.tone}>{tag.label}</Chip></div>}
      {row && <TileRow row={row} onNavigate={onNavigate} />}
      <div className="mt-auto flex flex-wrap gap-2 pt-1.5">
        <TileAction link={primary} primary onNavigate={onNavigate} />
        {secondary && <TileAction link={secondary} onNavigate={onNavigate} />}
      </div>
    </TileBox>
  );
}
