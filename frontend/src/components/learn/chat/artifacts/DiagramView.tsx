"use client";
// DiagramView: split out of LessonViews.tsx so each artifact view has its own file (owner, 2026-12-01).
import type { Artifact, DiagramStep } from "./model";
import React, { useId, useState } from "react";
import { cn } from "@/lib/cn";
import { Block, Body, Counter, Readouts } from "./Block";
import { KIND } from "./model";
import { LESSON_COPY } from "./lessonCopy";
import s from "./DiagramView.module.css";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;
type Cell = DiagramStep["cells"][number];
type Row = Of<"diagram">["rows"][number];

/** A track is drawn as a list (nodes and next pointers) when its name says so, otherwise as an array. */
const isList = (label: string) => /list|node|chain/i.test(label);
/** A cell that names a pointer (head, tail) rather than holding a value. */
const isPointer = (label: string) => /^(head|tail|front|rear|top|null|nil|none)$/i.test(label.trim());
/** How a cell reads aloud. */
const spoken = (c: Cell) => (c.label.trim() === "" ? "empty" : c.label) + (c.on ? " (changed)" : "");

/** A next pointer drawn between two nodes. */
function Arrow() {
  return (
    <svg className={s.arrow} viewBox="0 0 24 10" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M1 5h20M17 1.5 21 5l-4 3.5" />
    </svg>
  );
}

/** An array: slots that share their walls, each index under its slot. */
function ArrayFigure({ cells, at }: { cells: Cell[]; at: number }) {
  return (
    <div className={s.figure} aria-hidden="true">
      {cells.map((c, i) => (
        <span key={i} className={s.slot}>
          {/* re-keyed per step so a lit cell replays its entrance */}
          <span key={at} className={s.cell} data-on={c.on || undefined} data-empty={c.label.trim() === "" || undefined}>{c.label}</span>
          <span className={s.index}>{i}</span>
        </span>
      ))}
    </div>
  );
}

/** A linked list: [value | next] nodes joined by arrows, a named pointer as a tag, the last next empty. */
function ListFigure({ cells, at }: { cells: Cell[]; at: number }) {
  const lastNode = cells.map((c) => !isPointer(c.label)).lastIndexOf(true);
  return (
    <div className={s.figure} aria-hidden="true">
      {cells.map((c, i) => (
        <span key={i} className={s.link}>
          {isPointer(c.label) ? (
            <span key={at} className={s.pointer} data-on={c.on || undefined}>{c.label}</span>
          ) : (
            <span key={at} className={s.node} data-on={c.on || undefined}>
              <span className={s.cell}>{c.label}</span>
              <span className={s.next}>{i === lastNode ? "∅" : <span className={s.dot} />}</span>
            </span>
          )}
          {i < cells.length - 1 && <Arrow />}
        </span>
      ))}
    </div>
  );
}

/** One track at the current step: its name, the drawing, and what the step did. */
function Track({ label, step, at }: { label: string; step: DiagramStep | undefined; at: number }) {
  const id = useId();
  const cells = step?.cells ?? [];
  const lit = cells.filter((c) => c.on).length;
  const Figure = isList(label) ? ListFigure : ArrayFigure;
  return (
    <li className={s.track} aria-labelledby={id} data-testid="artifact-diagram-track">
      <div className={s.trackHead}>
        <h3 id={id} className={s.trackName}>{label}</h3>
        {lit > 0 && <span className={s.trackNote}>{lit === 1 ? "1 cell changed" : `${lit} cells changed`}</span>}
      </div>
      <p className="sr-only">{`${label}: ${cells.map(spoken).join(", ")}.`}</p>
      <Figure cells={cells} at={at} />
      {step && <p className={s.caption}>{step.caption}</p>}
    </li>
  );
}

/** The comparison's header and rows, without the copy of each row's label that
 *  some bodies repeat as a first column ("Operation" | "Insert at front" | ...). */
export function tableOf(columns: string[], rows: Row[]): { corner: string; columns: string[]; rows: Row[] } {
  const same = (a = "", b = "") => a.trim().toLowerCase() === b.trim().toLowerCase();
  const repeated = columns.length > 2 && rows.length > 0 && rows.every((r) => r.cells.length === columns.length && same(r.cells[0], r.label));
  return repeated ? { corner: columns[0], columns: columns.slice(1), rows: rows.map((r) => ({ ...r, cells: r.cells.slice(1) })) } : { corner: "", columns, rows };
}

/** A Big-O cost's rank (lower is cheaper); null for anything that is not one. */
const RANKS: Record<string, number> = { "o(1)": 0, "o(logn)": 1, "o(n)": 2, "o(nlogn)": 3, "o(n^2)": 4, "o(n²)": 4, "o(n^3)": 5, "o(n³)": 5, "o(2^n)": 6, "o(n!)": 7 };
const rankOf = (cell: string): number | null => RANKS[cell.replace(/\s+/g, "").toLowerCase()] ?? null;

/** The column whose cost is the row's single cheapest, when every cell is a Big-O cost; -1 otherwise. */
export function cheapest(cells: string[]): number {
  const ranks = cells.map(rankOf);
  if (ranks.length < 2 || ranks.some((r) => r === null)) return -1;
  const min = Math.min(...(ranks as number[]));
  return ranks.filter((r) => r === min).length === 1 ? ranks.indexOf(min) : -1;
}

function Check() {
  return (
    <svg className={s.check} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12l5 5L20 7" />
    </svg>
  );
}

/** What each one costs: the emphasised row stands out, the cheaper cost in a row is ticked. */
function Costs({ columns, rows }: { columns: string[]; rows: Row[] }) {
  const t = tableOf(columns, rows);
  return (
    <div className={s.tableWrap} tabIndex={0} role="region" aria-label={LESSON_COPY.costs}>
      <table className={s.table}>
        <thead>
          <tr>
            {t.corner ? <th scope="col" className={s.corner}>{t.corner}</th> : <td />}
            {t.columns.map((c) => <th key={c} scope="col" className="h-serif">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {t.rows.map((r) => {
            const best = cheapest(r.cells);
            return (
              <tr key={r.label} className={cn(r.emphasis && s.emphasis)} data-emphasis={r.emphasis || undefined}>
                <th scope="row"><span className={s.rowLabel}>{r.label}{r.emphasis && <span className={s.tested}>Most tested</span>}</span></th>
                {r.cells.map((c, i) => (
                  <td key={i}>
                    <span className={cn(rankOf(c) !== null && s.code, i === best && s.best)}>
                      {c}{i === best && <><Check /><span className="sr-only"> (cheaper)</span></>}
                    </span>
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Back, Step, Start over, and a numbered pip per step to jump straight to it. */
function Controls({ at, total, go }: { at: number; total: number; go: (k: number) => void }) {
  return (
    <div className={s.controls}>
      <div className={s.buttons}>
        <button type="button" className="btn btn--primary" data-testid="artifact-diagram-step" aria-disabled={at >= total - 1} onClick={() => go(at + 1)}>{LESSON_COPY.step}</button>
        <button type="button" className="btn" data-testid="artifact-diagram-back" aria-disabled={at === 0} onClick={() => go(at - 1)}>{LESSON_COPY.back}</button>
        <button type="button" className="btn" data-testid="artifact-diagram-restart" onClick={() => go(0)}>{LESSON_COPY.restart}</button>
      </div>
      <ol className={s.pips} aria-label="Steps">
        {Array.from({ length: total }, (_, k) => (
          <li key={k}>
            <button type="button" className={s.pip} aria-current={k === at ? "step" : undefined} data-seen={k < at || undefined}
              aria-label={`Go to step ${k + 1}`} data-testid={`artifact-diagram-goto-${k + 1}`} onClick={() => go(k)}>{k + 1}</button>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** Tracks drawn as real structures (an array's slots, a list's nodes) stepped
 *  through together, the cells each step touches lit, then the costs. */
export function DiagramView({ a }: { a: Of<"diagram"> }) {
  const [at, setAt] = useState(0);
  const total = Math.max(1, ...a.tracks.map((t) => t.steps.length));
  const stepOf = (t: Of<"diagram">["tracks"][number]) => t.steps[Math.min(at, t.steps.length - 1)];
  // the work so far: every cell a track's steps have touched, up to this one
  const touched = a.tracks.map((t) => t.steps.slice(0, at + 1).reduce((n, st) => n + st.cells.filter((c) => c.on).length, 0));
  const fewest = Math.min(...touched);
  const win = (n: number) => at > 0 && n === fewest && touched.filter((x) => x === fewest).length === 1;
  const go = (k: number) => setAt(Math.max(0, Math.min(total - 1, k)));
  return (
    <div className={s.root} data-testid="artifact-diagram">
      <Block tone={KIND.diagram.tone} icon={KIND.diagram.icon} label="Diagram" title={a.topic}
        actions={total > 1 ? <Counter>{`Step ${at + 1} of ${total}`}</Counter> : undefined}>
        <Body>
          {a.tracks.length > 1 && (
            <Readouts items={a.tracks.map((t, i) => ({ value: touched[i], note: `cells changed in the ${t.label.toLowerCase()}`, win: win(touched[i]) }))} />
          )}
          <ol className={s.tracks}>
            {a.tracks.map((t) => <Track key={t.label} label={t.label} step={stepOf(t)} at={at} />)}
          </ol>
          <p className="sr-only" role="status">{`Step ${at + 1} of ${total}. ${a.tracks.map((t) => stepOf(t)?.caption ?? "").join(" ")}`}</p>
          {total > 1 && <Controls at={at} total={total} go={go} />}
        </Body>
      </Block>
      {a.rows.length > 0 && (
        <Block tone={KIND.sheet.tone} icon={KIND.sheet.icon} label="Comparison" title={LESSON_COPY.costs}>
          <Costs columns={a.columns} rows={a.rows} />
        </Block>
      )}
    </div>
  );
}
