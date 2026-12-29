"use client";
/**
 * The pieces the Study list pages (Quizzes, Flashcards, Study guides) are built
 * from, so the three read as one template:
 *
 *   ListHeader ....... back chevron, title, muted meta line, actions on the right
 *   NextAction ....... the green next-action block (the Study hero's look): the
 *                      tool's glyph, a kicker, a sans title, one sentence,
 *                      concept chips and two buttons. `aside` splits it in two
 *                      (the Study guides page's "It would start with").
 *   BarChartTile ..... a panel with a label, a small bar chart and a footnote
 *   ListSection ...... a labelled list: the label, a control on the right
 *                      (sort), then its rows
 *   ListRow .......... a 40px ring badge, a two-line name and meta, a chip and
 *                      a link or button on the right
 *   DashedAddRow ..... the list's last row: a dashed "+" circle and a label
 *   DashedAddTile .... the same in a grid of cards: a dashed card that adds one
 *
 * Headings follow the shell (useShellHeadings): the title is an h2 under the
 * sidebar's "Study" h1, and section labels an h3.
 *
 * Colours are tokens; a value read at runtime (a score's colour, a bar's
 * height) is the only inline style.
 */
import React from "react";
import Link from "next/link";
import { cn } from "@/lib/cn";
import { Icon } from "../../Icon";
import { Glyph, TOOL } from "../hubUi";
import type { ToolKey } from "../useToolNav";
import { useShellHeadings } from "./StudyShell";

/* ── Header ─────────────────────────────────────────────────────────── */

export function ListHeader({ title, meta, backHref, actions }: {
  title: string;
  meta?: string | null;
  /** The Study page for the same course; none while hide_study hides Study. */
  backHref: string | null;
  actions?: React.ReactNode;
}) {
  const { title: H } = useShellHeadings();
  return (
    <header className="flex min-w-0 flex-wrap items-center gap-3 border-b border-border pb-4">
      {backHref && (
        <Link href={backHref} aria-label="Back to Study" data-testid="study-list-back"
          className="grid size-8 shrink-0 place-items-center rounded-md text-text-dim no-underline transition-colors duration-(--dur-fast) hover:bg-bg-subtle hover:text-text">
          <Icon name="chev-left" size={16} />
        </Link>
      )}
      <div className="flex min-w-0 grow basis-48 flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
        <H className="h-serif m-0 text-4xl leading-tight tracking-[-0.01em] text-text">{title}</H>
        {meta && <span data-testid="study-list-meta" className="text-sm text-text-muted">{meta}</span>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

/* ── The green next-action block ────────────────────────────────────── */

/** A concept chip on the green block. */
export function GreenChip({ children, title }: { children: React.ReactNode; title?: string }) {
  return (
    <li title={title} className="inline-flex h-6 max-w-56 items-center truncate rounded-full bg-sidenav-wash px-2.5 text-xs font-semibold">
      <span className="truncate">{children}</span>
    </li>
  );
}

/** Up to `max` names as chips, then "+N more". */
export function ConceptChips({ names, max = 3, label = "Concepts" }: { names: string[]; max?: number; label?: string }) {
  if (names.length === 0) return null;
  const shown = names.slice(0, max);
  const rest = names.length - shown.length;
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-wrap gap-1.5 p-0">
      {shown.map(n => <GreenChip key={n} title={n}>{n}</GreenChip>)}
      {rest > 0 && <GreenChip title={names.slice(max).join(", ")}>+{rest} more</GreenChip>}
    </ul>
  );
}

/** The block's buttons: white primary, dark-wash secondary. Each is a real
 *  button, or a link when given an href. */
export type GreenAction = { label: string; onClick?: () => void; href?: string; testId?: string; disabled?: boolean };

const GREEN_BTN = "inline-flex h-8.5 cursor-pointer items-center justify-center rounded-md border-0 px-3 text-md font-semibold whitespace-nowrap no-underline transition-colors duration-(--dur-fast) disabled:cursor-default disabled:bg-bg-subtle disabled:text-ink-400";
const GREEN_PRIMARY = "bg-white text-brand-forest hover:bg-sap-50";
const GREEN_SECONDARY = "bg-sidenav-wash-strong text-sidenav-fg hover:bg-sidenav-wash";

export function GreenButton({ action, primary = false }: { action: GreenAction; primary?: boolean }) {
  const cls = cn(GREEN_BTN, primary ? GREEN_PRIMARY : GREEN_SECONDARY);
  if (action.href && !action.disabled) {
    return <Link href={action.href} data-testid={action.testId} onClick={action.onClick} className={cls}>{action.label}</Link>;
  }
  return <button type="button" data-testid={action.testId} disabled={action.disabled} onClick={action.onClick} className={cls}>{action.label}</button>;
}

export interface NextActionProps {
  tool: ToolKey;
  /** "Next quiz · moves mastery". */
  kicker: string;
  title: string;
  /** One sentence under the title. */
  body?: React.ReactNode;
  /** Concept chips, under the sentence. */
  chips?: React.ReactNode;
  primary?: GreenAction | null;
  secondary?: GreenAction | null;
  /** The right half of a split block, past a hairline. */
  aside?: React.ReactNode;
  testId?: string;
  /** The section's accessible name. */
  label: string;
  className?: string;
}

export function NextAction({ tool, kicker, title, body, chips, primary, secondary, aside, testId, label, className }: NextActionProps) {
  const look = TOOL[tool];
  const { section: H } = useShellHeadings();
  return (
    <section aria-label={label} data-testid={testId}
      className={cn("grid min-w-0 content-start gap-4.5 rounded-lg bg-sidenav-bg px-5 py-5 text-sidenav-fg",
        aside && "@4xl/main:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @4xl/main:gap-x-6", className)}>
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex items-center gap-3">
          {/* The tool's own tint (hubUi TOOL): a value read at runtime, so a style.
              36px with a 20px glyph, the size the Study hub's tool boxes head with. */}
          <span aria-hidden="true" className="grid size-9 shrink-0 place-items-center rounded-sm" style={{ background: look.bg, color: look.fg }}>
            <Glyph name={look.icon} size={20} />
          </span>
          <span className="text-md">{kicker}</span>
        </div>
        <H className="m-0 font-sans text-2xl leading-tight font-semibold tracking-[-0.01em] text-sidenav-fg">{title}</H>
        {body && <p className="m-0 text-md leading-normal">{body}</p>}
        {chips}
        {(primary || secondary) && (
          <div className="mt-auto flex flex-wrap gap-2 pt-2">
            {primary && <GreenButton action={primary} primary />}
            {secondary && <GreenButton action={secondary} />}
          </div>
        )}
      </div>
      {aside && (
        <div className="flex min-w-0 flex-col gap-2 border-t border-sidenav-fg/20 pt-4 @4xl/main:border-t-0 @4xl/main:border-l @4xl/main:pt-0 @4xl/main:pl-6">
          {aside}
        </div>
      )}
    </section>
  );
}

/* ── Chart tile ─────────────────────────────────────────────────────── */

export interface Bar {
  key: string;
  /** Under the bar ("Nov 13", "Fri"). */
  label: string;
  /** 0..max. */
  value: number;
  /** Over the bar ("75%", "8"); none for an empty bar. */
  display?: string | null;
}

/** A panel with a label (and a note on the right), bars, and one footnote. */
export function BarChartTile({ label, note, bars, max, footnote, tone = "quiz", empty, testId }: {
  label: string;
  note?: string;
  bars: Bar[];
  /** The value a full-height bar stands for. */
  max: number;
  footnote?: React.ReactNode;
  tone?: "quiz" | "cards";
  /** Shown instead of the bars when there are none. */
  empty?: React.ReactNode;
  testId?: string;
}) {
  const id = React.useId();
  const { section: H } = useShellHeadings();
  const fill = tone === "quiz" ? "bg-tool-quiz" : "bg-brand-forest";
  const ink = tone === "quiz" ? "text-tool-quiz" : "text-brand-forest";
  return (
    <section aria-labelledby={id} data-testid={testId} className="flex min-w-0 flex-col gap-3 rounded-lg border border-border bg-bg-panel p-4.5 shadow-sm">
      <div className="flex items-baseline justify-between gap-3">
        <H id={id} className="m-0 font-sans text-sm font-semibold text-text-dim">{label}</H>
        {note && <span className="text-sm text-text-muted">{note}</span>}
      </div>
      {bars.length === 0
        ? <div className="flex flex-1 items-center text-sm text-text-muted">{empty}</div>
        : (
          <ol aria-label={label} className="m-0 flex h-36 flex-1 list-none items-end gap-3 border-b border-border p-0">
            {bars.map(b => {
              const h = max > 0 ? Math.max(0, Math.min(1, b.value / max)) : 0;
              return (
                <li key={b.key} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1">
                  {b.display && <span className={cn("text-sm font-semibold", ink)}>{b.display}</span>}
                  {/* The bar's height is the data's: a runtime value. An empty bar is a 3px stub (a class). */}
                  <span aria-hidden="true" className={cn("block w-full max-w-12 rounded-t-xs", b.value > 0 ? fill : "h-0.75 bg-border")}
                    style={b.value > 0 ? { height: `${Math.round(h * 100)}%` } : undefined} />
                  <span className="sr-only">{b.label}: {b.display ?? "none"}</span>
                </li>
              );
            })}
          </ol>
        )}
      {bars.length > 0 && (
        <ol aria-hidden="true" className="m-0 -mt-2 flex list-none gap-3 p-0">
          {bars.map(b => <li key={b.key} className="min-w-0 flex-1 truncate text-center text-xs text-text-muted">{b.label}</li>)}
        </ol>
      )}
      {footnote && <p className="m-0 text-sm text-text-dim">{footnote}</p>}
    </section>
  );
}

/* ── The list ───────────────────────────────────────────────────────── */

export function ListSection({ label, control, children, testId, className }: {
  label: string;
  /** On the label's right: the sort, a search. */
  control?: React.ReactNode;
  children: React.ReactNode;
  testId?: string;
  className?: string;
}) {
  const id = React.useId();
  const { section: H } = useShellHeadings();
  return (
    <section aria-labelledby={id} data-testid={testId} className={cn("flex min-w-0 flex-col gap-1", className)}>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
        <H id={id} className="m-0 font-sans text-sm font-semibold text-text-dim">{label}</H>
        {control && <div className="flex flex-wrap items-center gap-2">{control}</div>}
      </div>
      {children}
    </section>
  );
}

/** A list's rows. */
export function ListRows({ children, label }: { children: React.ReactNode; label: string }) {
  return <ul aria-label={label} className="m-0 flex list-none flex-col p-0">{children}</ul>;
}

const RING = { box: 40, r: 17, stroke: 3.5 };

/** The 40px ring: a score's arc in its colour, or a full ring around a count. */
export function RingBadge({ pct, text, color }: {
  /** 0..100: how much of the ring is drawn; null for a full ring. */
  pct: number | null;
  /** In the middle ("75%", "8"). */
  text: string;
  /** The arc's colour (a CSS value read at runtime). */
  color: string;
}) {
  const c = 2 * Math.PI * RING.r;
  const drawn = pct === null ? c : (Math.max(0, Math.min(100, pct)) / 100) * c;
  return (
    <span className="relative grid size-10 shrink-0 place-items-center" aria-hidden="true">
      <svg width={RING.box} height={RING.box} viewBox={`0 0 ${RING.box} ${RING.box}`} className="absolute inset-0 -rotate-90">
        <circle cx={RING.box / 2} cy={RING.box / 2} r={RING.r} fill="none" strokeWidth={RING.stroke} className="stroke-border" />
        <circle cx={RING.box / 2} cy={RING.box / 2} r={RING.r} fill="none" stroke={color} strokeWidth={RING.stroke}
          strokeLinecap="round" strokeDasharray={`${drawn} ${c}`} />
      </svg>
      <span className="relative text-xs font-semibold text-text">{text}</span>
    </span>
  );
}

export type RowChipTone = "up" | "down" | "info" | "neutral";

const CHIP_TONE: Record<RowChipTone, string> = {
  up: "bg-sap-100 text-sap-700",
  down: "bg-err-soft text-err-ink",
  info: "bg-info-soft text-info",
  neutral: "bg-bg-subtle text-text-dim",
};

export function RowChip({ tone, children }: { tone: RowChipTone; children: React.ReactNode }) {
  return <span className={cn("inline-flex h-5.5 items-center rounded-full px-2 text-xs font-semibold whitespace-nowrap", CHIP_TONE[tone])}>{children}</span>;
}

/** The row's action on the right: a link, or a button. */
export type RowAction = { label: string; href?: string; onClick?: () => void; testId?: string; ariaLabel?: string };

const ROW_ACTION = "cursor-pointer border-0 bg-transparent p-0 text-md font-semibold whitespace-nowrap text-brand-forest no-underline hover:underline";

function RowActionEl({ action }: { action: RowAction }) {
  if (action.href) {
    return <Link href={action.href} data-testid={action.testId} aria-label={action.ariaLabel} onClick={action.onClick} className={ROW_ACTION}>{action.label}</Link>;
  }
  return <button type="button" data-testid={action.testId} aria-label={action.ariaLabel} onClick={action.onClick} className={ROW_ACTION}>{action.label}</button>;
}

export function ListRow({ ring, title, meta, chip, action, testId }: {
  ring: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  chip?: React.ReactNode;
  action?: RowAction | null;
  testId?: string;
}) {
  return (
    <li data-testid={testId} className="flex min-w-0 items-center gap-3.5 border-b border-border py-3">
      {ring}
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-base font-semibold text-text">{title}</span>
        {meta && <span className="truncate text-sm text-text-muted">{meta}</span>}
      </span>
      {chip && <span className="shrink-0">{chip}</span>}
      {action && <span className="flex w-28 shrink-0 justify-end"><RowActionEl action={action} /></span>}
    </li>
  );
}

/** The list's last row: a dashed "+" circle and what it adds. A real button. */
export function DashedAddRow({ label, onClick, testId }: { label: string; onClick: () => void; testId?: string }) {
  return (
    <li className="list-none">
      <button type="button" data-testid={testId} onClick={onClick}
        className="group flex w-full cursor-pointer items-center gap-3.5 border-0 bg-transparent py-3 text-left">
        <span aria-hidden="true" className="grid size-10 shrink-0 place-items-center rounded-full border border-dashed border-border-strong text-text-dim transition-colors duration-(--dur-fast) group-hover:border-brand-forest group-hover:text-brand-forest">
          <Icon name="plus" size={14} />
        </span>
        <span className="text-base font-semibold text-text transition-colors duration-(--dur-fast) group-hover:text-brand-forest">{label}</span>
      </button>
    </li>
  );
}

/** A card grid's last tile: a dashed card that says what it adds. A real button. */
export function DashedAddTile({ label, note, onClick, testId }: { label: string; note: string; onClick: () => void; testId?: string }) {
  return (
    <li className="flex min-w-0">
      <button type="button" data-testid={testId} onClick={onClick}
        className="group flex min-h-60 flex-1 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border-strong bg-transparent p-5 text-center transition-colors duration-(--dur-fast) hover:border-brand-forest">
        <span className="inline-flex items-center gap-2 text-base font-semibold text-text transition-colors duration-(--dur-fast) group-hover:text-brand-forest">
          <Icon name="plus" size={14} />{label}
        </span>
        <span className="text-sm text-text-muted">{note}</span>
      </button>
    </li>
  );
}

/** The template's top row: the green block beside the chart tile, stacked when narrow. */
export function NextRow({ children }: { children: React.ReactNode }) {
  return <div className="grid gap-3 @3xl/main:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">{children}</div>;
}
