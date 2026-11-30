"use client";
// The frame every artifact is drawn in: the study guide reader's block
// (studyGuide/reader/blocks/blocks.module.css) in Tailwind on the same tokens.
// A header bar with the kind's icon tile, its label and a title, actions on the
// right; the body; an optional footer. No accent stripe on any edge.
import React from "react";
import { cn } from "@/lib/cn";
import type { Tone } from "./model";

export const TONE: Record<Tone, string> = {
  info: "bg-info-soft text-info",
  err: "bg-err-soft text-err",
  accent: "bg-sap-100 text-brand-forest",
  amber: "bg-warn-soft text-warn",
  plum: "bg-[color-mix(in_srgb,var(--c-plum)_14%,var(--bg-panel))] text-c-plum",
};

export function Glyph({ d, size = 15 }: { d: string; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

export function Tile({ tone, glyph }: { tone: Tone; glyph: string }) {
  return (
    <span className={cn("grid size-7 flex-none place-items-center rounded-[8px]", TONE[tone])} aria-hidden="true">
      <Glyph d={glyph} />
    </span>
  );
}

export function Block({ tone, glyph, label, title, actions, footer, testId, children }: {
  tone: Tone;
  glyph: string;
  label: string;
  title?: React.ReactNode;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="group" aria-label={typeof title === "string" ? `${label}: ${title}` : label} data-testid={testId}
      className="overflow-hidden rounded-lg border border-border bg-bg-panel font-sans text-[15px] leading-[1.45] text-text shadow-sm">
      <div className="flex min-h-[52px] flex-wrap items-center justify-between gap-x-2.5 gap-y-2 border-b border-border bg-bg py-2 pr-3 pl-3.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Tile tone={tone} glyph={glyph} />
          <span className="label-micro">{label}</span>
          {title && <span className="font-bold">{title}</span>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
      {children}
      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border px-3.5 py-2.5 text-md text-text-muted">{footer}</div>
      )}
    </div>
  );
}

/** The block's padded body. */
export function Body({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-3.5 p-[18px]", className)}>{children}</div>;
}

/** A counter in a block's header ("3 of 5 steps"). */
export function Counter({ children }: { children: React.ReactNode }) {
  return <span className="whitespace-nowrap px-1.5 text-sm text-text-muted">{children}</span>;
}

/** A numbered row (the reader's mistakes and steps): a badge, then a stack. */
export function NumberedRow({ n, tone = "err", children }: { n: React.ReactNode; tone?: Tone | "plain"; children: React.ReactNode }) {
  return (
    <li className="flex gap-3.5 border-b border-border p-4 last:border-b-0">
      <span className={cn("grid size-6 flex-none place-items-center rounded-[7px] text-md font-bold", tone === "plain" ? "bg-bg-soft text-text-dim" : TONE[tone])}>{n}</span>
      <div className="flex min-w-0 flex-col gap-1">{children}</div>
    </li>
  );
}

/** Two or three big numbers side by side (the reader's chart readout). */
export function Readouts({ items }: { items: { value: React.ReactNode; note: string; win?: boolean }[] }) {
  return (
    <div className="grid overflow-hidden rounded-md border border-border" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((it, i) => (
        <div key={i} className={cn("flex min-w-0 flex-col gap-0.5 border-r border-border px-3.5 py-3 last:border-r-0", it.win && "bg-sap-50")}>
          <span className="font-serif text-3xl leading-[1.1] font-semibold">{it.value}</span>
          <span className="text-md font-bold text-text-muted">{it.note}</span>
        </div>
      ))}
    </div>
  );
}

/** The reader's comparison table. */
export function Comparison({ columns, rows }: { columns: string[]; rows: { label: string; cells: string[]; emphasis?: boolean }[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead>
          <tr>
            <td className="border-b border-border px-4 py-3" />
            {columns.map((c) => <th key={c} scope="col" className="border-b border-border px-4 py-3 text-left font-serif text-xl font-semibold">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={cn("[&:last-child>*]:border-b-0", r.emphasis && "bg-sap-50")}>
              <th scope="row" className={cn("border-b border-border px-4 py-3 text-left font-bold text-text-dim", r.emphasis && "text-sap-900")}>
                {r.label}
                {r.emphasis && <span className="ml-1.5 inline-flex h-5 items-center rounded-full bg-brand-forest px-[7px] align-[1px] text-xs font-bold whitespace-nowrap text-white">Most tested</span>}
              </th>
              {r.cells.map((c, i) => <td key={i} className={cn("border-b border-border px-4 py-3 font-code text-md", r.emphasis && "font-bold")}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A soft box with a small heading (a nudge, "Next time", a key idea). */
export function Callout({ label, tone = "accent", children }: { label: string; tone?: "accent" | "warn" | "err"; children: React.ReactNode }) {
  const box = tone === "accent" ? "border border-sap-200 bg-sap-50" : tone === "warn" ? "bg-warn-soft" : "bg-err-soft";
  const head = tone === "accent" ? "text-sap-900" : tone === "warn" ? "text-warn" : "text-err";
  return (
    <div className={cn("flex flex-col gap-1.5 rounded-md px-4 py-3.5", box)}>
      <span className={cn("label-micro font-bold", head)}>{label}</span>
      <div className="m-0 text-base leading-normal">{children}</div>
    </div>
  );
}

/** The reader's "If you only remember three things" list. */
export function Takeaways({ items }: { items: string[] }) {
  return (
    <section aria-label="Key takeaways" className="flex flex-col gap-2.5">
      <span className="label-micro">{items.length === 3 ? "If you only remember three things" : "Key takeaways"}</span>
      <ol className="m-0 flex list-none flex-col p-0">
        {items.map((t, i) => (
          <li key={i} className="flex items-baseline gap-[18px] border-b border-border py-3.5 text-lg leading-[1.45] first:pt-1 last:border-b-0">
            <span className="w-7 flex-none font-display text-[28px] leading-none text-sap-500">{i + 1}</span>
            <span>{t}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

/** A line that links the artifact to where it lives (Flashcards, Quiz, Study). */
export function LinkRow({ children, action }: { children: React.ReactNode; action: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-dashed border-border-strong py-2.5 pr-3 pl-3.5 text-sm leading-[1.45] text-text-dim">
      <span>{children}</span>
      {action}
    </div>
  );
}
