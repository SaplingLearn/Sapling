"use client";
// SheetView: one page for the exam (the cheat sheet artifact). Dense but calm:
// the takeaways as a numbered list, the traps from the student's own answers
// as "watch out" cards beside them when the sheet is wide, the comparison as
// a table (a card per row when narrow), and the template as numbered code
// with its line tags. Layout and print rules: SheetView.module.css.
import type { Artifact, ComparisonRow, LineTags } from "./model";
import React, { useEffect, useId, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { ConceptTag, Tile, conceptLabel, highlightLines } from "./Block";
import { KIND, type Tone } from "./model";
import { LESSON_COPY } from "./lessonCopy";
import s from "./SheetView.module.css";

import { Button } from "@/components/ui";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;
type Sheet = Of<"sheet">;

export const SHEET_COPY = {
  remember: "Remember",
  remember3: "If you only remember three things",
  watch: "Watch out",
  compare: "Side by side",
  template: "Template",
  mostTested: "Most tested",
  item: "Item",
  print: "Print",
  printLabel: "Print this cheat sheet",
  code: (title: string) => `Code: ${title}`,
};

/** Text with its backticked spans set as code (the model writes code that way). */
export function InlineCode({ text }: { text: string }) {
  const parts = text.split("`");
  if (parts.length < 3) return <>{text}</>;
  return <>{parts.map((p, i) => (i % 2 === 1 && i < parts.length - 1 ? <code key={i} className={s.inlineCode}>{p}</code> : <React.Fragment key={i}>{p}</React.Fragment>))}</>;
}

const same = (a: string | undefined, b: string) => (a ?? "").trim().toLowerCase() === b.trim().toLowerCase();

/** The comparison as a table. `columns` may name the row-label column too:
 *  either every row repeats its label as its first cell, or every row has one
 *  cell fewer than there are columns. Then the first column heads the labels. */
export function tableOf(columns: string[], rows: ComparisonRow[]) {
  const n = columns.length;
  const repeats = n > 1 && rows.length > 0 && rows.every((r) => r.cells.length === n && same(r.cells[0], r.label));
  const short = n > 1 && rows.length > 0 && rows.every((r) => r.cells.length === n - 1);
  if (repeats) return { corner: columns[0], columns: columns.slice(1), rows: rows.map((r) => ({ ...r, cells: r.cells.slice(1) })) };
  if (short) return { corner: columns[0], columns: columns.slice(1), rows };
  return { corner: "", columns, rows };
}

const CODEY = /[=()[\]{}*+<>_/%]|\w\.\w/;
/** A column is set in the code face when most of its cells look like code. */
function codeColumns(columns: string[], rows: ComparisonRow[]): boolean[] {
  return columns.map((_, i) => {
    const cells = rows.map((r) => r.cells[i] ?? "").filter(Boolean);
    return cells.length > 0 && cells.filter((c) => CODEY.test(c)).length * 2 >= cells.length;
  });
}

function Section({ tone, icon, title, note, full, testId, children }: {
  tone: Tone; icon: string; title: string; note?: string; full?: boolean; testId?: string; children: React.ReactNode;
}) {
  const id = useId();
  return (
    <section aria-labelledby={id} className={cn(s.section, full && s.full)} data-testid={testId}>
      <div className={s.sectionHead}>
        <Tile tone={tone} icon={icon} />
        <h3 id={id} className="h-serif m-0 text-xl leading-[1.2]">{title}</h3>
        {note && <span className={s.sectionNote}>{note}</span>}
      </div>
      {children}
    </section>
  );
}

function Comparison({ columns, rows }: { columns: string[]; rows: ComparisonRow[] }) {
  const t = tableOf(columns, rows);
  const code = codeColumns(t.columns, t.rows);
  return (
    <div className={s.tableWrap}>
      <table className={s.table}>
        <thead>
          <tr>
            <th scope="col">{t.corner || <span className="sr-only">{SHEET_COPY.item}</span>}</th>
            {t.columns.map((c) => <th key={c} scope="col">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r) => (
            <tr key={r.label} data-emphasis={r.emphasis ? "true" : undefined}>
              <th scope="row">
                <span className={s.rowLabel}>
                  {r.label}
                  {r.emphasis && <span className={s.badge}>{SHEET_COPY.mostTested}</span>}
                </span>
              </th>
              {r.cells.map((c, i) => <td key={i} data-col={t.columns[i] ?? ""} className={cn(code[i] && s.codeCell)}>{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Template({ title, code, tags }: { title: string; code: string; tags?: LineTags }) {
  return (
    // A region that can scroll sideways: reachable and named (axe scrollable-region-focusable).
    <div className={s.code} tabIndex={0} role="region" aria-label={SHEET_COPY.code(title)}>
      {highlightLines(code).map((html, i) => {
        const tag = tags?.[String(i)];
        return (
          <div key={i} className={s.line} data-tagged={tag ? "true" : undefined}>
            <span className={s.ln} aria-hidden="true">{i + 1}</span>
            {/* highlight.js escapes the code; the only markup is its own spans */}
            <span className={s.src} dangerouslySetInnerHTML={{ __html: html }} />
            {tag && <span className={s.tag} data-testid={`code-tag-${i}`}>{tag}</span>}
          </div>
        );
      })}
    </div>
  );
}

/** The sheet's sections. Drawn in the pane, and again on its own for print. */
function SheetBody({ a }: { a: Sheet }) {
  const take = a.takeaways.length > 0;
  const traps = a.traps.length > 0;
  const t = a.rows.length > 0 ? tableOf(a.columns, a.rows) : null;
  return (
    <div className={s.grid}>
      {take && (
        <Section tone={KIND.sheet.tone} icon="art-bulb" full={!traps} title={a.takeaways.length === 3 ? SHEET_COPY.remember3 : SHEET_COPY.remember}>
          <ol className={s.takeaways}>
            {a.takeaways.map((k, i) => (
              <li key={i}><span className={s.takeNum} aria-hidden="true">{i + 1}</span><span><InlineCode text={k} /></span></li>
            ))}
          </ol>
        </Section>
      )}
      {traps && (
        <Section tone="amber" icon="art-alert" full={!take} title={SHEET_COPY.watch} testId="artifact-sheet-traps"
          note={a.trapsSource === "mistakes" ? LESSON_COPY.trapsMine : LESSON_COPY.trapsCommon}>
          <ol className={s.traps}>
            {a.traps.map((x, i) => (
              <li key={i} className={s.trap}>
                <span className={s.trapMark} aria-hidden="true">{i + 1}</span>
                <div className={s.trapBody}>
                  <span className={s.trapTitle}><InlineCode text={x.title} /></span>
                  <p className={s.trapFix}><InlineCode text={x.fix} /></p>
                </div>
              </li>
            ))}
          </ol>
        </Section>
      )}
      {t && (
        <Section tone={KIND.sheet.tone} icon={KIND.sheet.icon} full title={t.columns.length > 1 ? t.columns.join(" vs. ") : SHEET_COPY.compare}>
          <Comparison columns={a.columns} rows={a.rows} />
        </Section>
      )}
      {a.template && (
        <Section tone="info" icon="art-code" full title={a.template.title || SHEET_COPY.template} testId="artifact-sheet-template">
          <Template title={a.template.title || SHEET_COPY.template} code={a.template.code} tags={a.template.tags} />
        </Section>
      )}
    </div>
  );
}

/** Print the sheet alone: a copy goes to <body> while the dialog is open. */
function usePrint() {
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    if (!printing) return;
    const done = () => setPrinting(false);
    window.addEventListener("afterprint", done);
    try { window.print(); } catch { done(); }
    return () => window.removeEventListener("afterprint", done);
  }, [printing]);
  return [printing, () => setPrinting(true)] as const;
}

/** One page for the exam: takeaways, the traps from the student's own answers, a comparison, a template. */
export function SheetView({ a }: { a: Sheet }) {
  const [printing, print] = usePrint();
  return (
    <article className={cn(s.sheet, "flex flex-col gap-4")} aria-label={a.title} data-testid="artifact-sheet">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <span className="flex min-w-0 items-center gap-1.5 text-sm text-text-muted">
          <span className="flex-none">{KIND.sheet.label}</span>
          <ConceptTag concept={conceptLabel(a.topic, a.title)} className="before:mr-1.5 before:content-['·']" />
        </span>
        <Button size="sm" onClick={print} aria-label={SHEET_COPY.printLabel} data-testid="artifact-sheet-print">
          {SHEET_COPY.print}
        </Button>
      </div>
      <SheetBody a={a} />
      {printing && typeof document !== "undefined" && createPortal(
        <div className={cn(s.printRoot, s.sheet)} data-testid="artifact-sheet-printout">
          <h1 className={s.printTitle}>{a.title}</h1>
          <SheetBody a={a} />
        </div>,
        document.body,
      )}
    </article>
  );
}
