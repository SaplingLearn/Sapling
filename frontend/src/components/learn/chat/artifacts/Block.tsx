"use client";
// The frame every artifact is drawn in, as Artifacts.dc.html draws it (its
// `.x-block`: the study guide reader's block on the same tokens). A header bar
// with the kind's icon tile, its label and a title, actions on the right; the
// body; an optional footer. Sizes the type scale lacks (15/17/19/28px) are the
// design's own.
import React from "react";
import { cn } from "@/lib/cn";
import hljs from "highlight.js/lib/common";
import "highlight.js/styles/github.css";
import codeCss from "./code.module.css";
import { Icon } from "@/components/Icon";
import type { Tone } from "./model";

export const TONE: Record<Tone, string> = {
  info: "bg-info-soft text-info",
  err: "bg-err-soft text-err",
  accent: "bg-sap-100 text-brand-forest",
  amber: "bg-warn-soft text-warn",
  plum: "bg-[color-mix(in_srgb,var(--c-plum)_14%,var(--bg-panel))] text-c-plum",
};

export function Tile({ tone, icon }: { tone: Tone; icon: string }) {
  return (
    <span className={cn("grid size-7 flex-none place-items-center rounded-[--spacing(2)]", TONE[tone])} aria-hidden="true">
      <Icon name={icon} size={15} />
    </span>
  );
}

/** What a lesson was made on, beside its kind: short and muted, the whole of
 *  it in the tooltip. Nothing when it only repeats the title (the pane's head
 *  already says that), or when there is none. */
export function conceptLabel(topic: string | null | undefined, title: string): string | null {
  const t = (topic ?? "").trim();
  if (!t || t.toLowerCase() === title.trim().toLowerCase()) return null;
  return t;
}

export function ConceptTag({ concept, className }: { concept: string | null; className?: string }) {
  if (!concept) return null;
  return (
    <span title={concept} data-testid="artifact-concept"
      className={cn("max-w-64 min-w-0 truncate text-sm text-text-muted", className)}>{concept}</span>
  );
}

export function Block({ tone, icon, label, title, name, concept, actions, footer, testId, children }: {
  tone: Tone;
  icon: string;
  label: string;
  title?: React.ReactNode;
  /** The group's accessible name when no title is shown (the pane's head shows it). */
  name?: string;
  /** What it was made on (`conceptLabel`): a muted tag after the label. */
  concept?: string | null;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  testId?: string;
  children: React.ReactNode;
}) {
  return (
    <div role="group" aria-label={name ?? (typeof title === "string" ? `${label}: ${title}` : label)} data-testid={testId}
      className="overflow-hidden rounded-lg border border-border bg-bg-panel font-sans text-base leading-[1.45] text-text shadow-sm">
      <div className="flex min-h-13 flex-wrap items-center justify-between gap-x-2.5 gap-y-2 border-b border-border bg-bg py-2 pr-3 pl-3.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2.5">
          <Tile tone={tone} icon={icon} />
          <span className="label-micro">{label}</span>
          {title && <span className="font-bold">{title}</span>}
          <ConceptTag concept={concept ?? null} />
        </div>
        {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
      {children}
      {footer && (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-t border-border px-3.5 py-2.5 text-md text-text-muted [&>span]:flex-[1_1_--spacing(45)]">{footer}</div>
      )}
    </div>
  );
}

/** The block's padded body. */
export function Body({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-col gap-3.5 p-4.5", className)}>{children}</div>;
}

/** A counter in a block's header ("3 of 5 steps"). */
export function Counter({ children }: { children: React.ReactNode }) {
  return <span className="px-1.5 text-sm whitespace-nowrap text-text-muted">{children}</span>;
}

/** A plum pill in a block's header ("Not graded", "Counts toward mastery"). */
export function Counts({ children }: { children: React.ReactNode }) {
  return (
    <span className="inline-flex h-5.5 items-center rounded-full bg-[color-mix(in_srgb,var(--c-plum)_14%,var(--bg-panel))] px-2 text-sm font-bold whitespace-nowrap text-c-plum">
      {children}
    </span>
  );
}

/** A numbered row (the reader's mistakes and steps): a badge, then a stack. */
export function NumberedRow({ n, tone = "err", children }: { n: React.ReactNode; tone?: Tone | "plain"; children: React.ReactNode }) {
  return (
    <li className="flex gap-3.5 border-b border-border p-4 last:border-b-0">
      <span className={cn("grid size-6 flex-none place-items-center rounded-[--spacing(1.75)] text-md font-bold", tone === "plain" ? "bg-bg-soft text-text-dim" : TONE[tone])}>{n}</span>
      <div className="flex min-w-0 flex-col gap-1">{children}</div>
    </li>
  );
}

/** The design's 19px serif question line (a practice question, a summary's headline). */
export function Question({ children }: { children: React.ReactNode }) {
  return <p className="m-0 font-serif text-xl leading-[1.4] font-semibold [overflow-wrap:anywhere]">{children}</p>;
}

/** Two or three big numbers side by side (the reader's chart readout). */
export function Readouts({ items }: { items: { value: React.ReactNode; note: string; win?: boolean }[] }) {
  return (
    <div className="grid overflow-hidden rounded-md border border-border" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
      {items.map((it, i) => (
        <div key={i} className={cn("flex min-w-0 flex-col gap-0.5 border-r border-border px-3.5 py-3 last:border-r-0", it.win && "bg-sap-50")}>
          <span className="h-serif text-3xl leading-[1.1]">{it.value}</span>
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
            <td className="border-b border-border px-4 py-3.25" />
            {columns.map((c) => <th key={c} scope="col" className="border-b border-border px-4 py-3.25 text-left h-serif text-xl">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label} className={cn("[&:last-child>*]:border-b-0", r.emphasis && "bg-sap-50")}>
              <th scope="row" className={cn("border-b border-border px-4 py-3.25 text-left font-bold text-text-dim", r.emphasis && "text-sap-900")}>
                {r.label}
                {r.emphasis && <span className="ml-1.5 inline-flex h-5 items-center rounded-full bg-brand-forest px-1.75 align-[--spacing(0.25)] text-sm font-bold whitespace-nowrap text-white">Most tested</span>}
              </th>
              {r.cells.map((c, i) => <td key={i} className={cn("border-b border-border px-4 py-3.25 font-code text-md", r.emphasis && "font-bold")}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** What a lesson's code is guessed among (the courses' languages). */
const LANGS = ["python", "javascript", "typescript", "java", "cpp", "c", "go", "rust", "sql"];

/** Code coloured as the chat colours it (highlight.js, github theme; inside
 *  `code.module.css`'s `.code`, the theme's low-contrast colours swapped), split
 *  into lines; a span left open at a line's end is closed there and reopened. */
export function highlightLines(code: string): string[] {
  const html = hljs.highlightAuto(code, LANGS).value;
  const open: string[] = [];
  return html.split("\n").map((line) => {
    const out = open.join("") + line;
    for (const m of line.matchAll(/<span[^>]*>|<\/span>/g)) {
      if (m[0] === "</span>") open.pop(); else open.push(m[0]);
    }
    return out + "</span>".repeat(open.length);
  });
}

/** Code, one line per row, the running line lit. */
export function CodeLines({ code, lit, tags }: { code: string; lit?: number | null; tags?: Record<string, string> }) {
  return (
    <div className={cn(codeCss.code, "overflow-x-auto rounded-md border border-border bg-bg-subtle py-3 font-code text-md leading-[1.55]")}>
      {highlightLines(code).map((html, i) => (
        <div key={i} data-lit={lit === i ? "true" : undefined}
          className={cn("flex min-h-[1.55em] items-baseline gap-2.5 px-3.5 whitespace-pre", lit === i && "bg-[color-mix(in_srgb,var(--brand-forest)_12%,transparent)]")}>
          {/* highlight.js escapes the code; the only markup is its own spans */}
          <span dangerouslySetInnerHTML={{ __html: html }} />
          {tags?.[String(i)] && (
            <span className="ml-auto pl-2.5 font-sans text-sm font-bold text-brand-forest" data-testid={`code-tag-${i}`}>{tags[String(i)]}</span>
          )}
        </div>
      ))}
    </div>
  );
}

/** The green "Right." / red "Not quite." bar under an answered question. */
export function Verdict({ right, children, action }: { right: boolean; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div role="status" className={cn("flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5 rounded-md px-4 py-3.5 [&>span]:flex-[1_1_--spacing(55)]",
      right ? "bg-sap-100 text-sap-800" : "bg-err-soft text-[color-mix(in_srgb,var(--err)_80%,var(--ink-900))]")}>
      <span>{children}</span>
      {action}
    </div>
  );
}

/** The reader's "If you only remember three things" list. */
export function Takeaways({ items }: { items: string[] }) {
  return (
    <section aria-label="Key takeaways" className="flex flex-col gap-2.5 font-sans">
      <span className="label-micro">{items.length === 3 ? "If you only remember three things" : "Key takeaways"}</span>
      <ol className="m-0 flex list-none flex-col p-0">
        {items.map((t, i) => (
          <li key={i} className="flex items-baseline gap-4.5 border-b border-border py-3.5 text-lg leading-[1.45] first:pt-1 last:border-b-0">
            <span className="w-7 flex-none h-serif text-3xl leading-none text-sap-500">{i + 1}</span>
            <span>{t}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}
