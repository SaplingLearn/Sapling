"use client";
// The lesson artifacts: a worked example, a step-through, a diagram and a
// cheat sheet. No source fills them yet (port map: "Next"); each renders the
// typed shape in model.ts so the agent that fills one has a viewer waiting.
import React, { useState } from "react";
import { cn } from "@/lib/cn";
import { Block, Body, Comparison, Counter, NumberedRow, Readouts, Takeaways } from "./Block";
import { KIND, type Artifact } from "./model";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

/** The study guide reader's worked example: the problem in the serif, steps revealed one at a time. */
export function ExampleView({ a }: { a: Of<"example"> }) {
  const [shown, setShown] = useState(1);
  const n = Math.min(shown, a.steps.length);
  return (
    <Block tone={KIND.example.tone} glyph={KIND.example.glyph} label="Worked example" testId="artifact-example"
      actions={<Counter>{n} of {a.steps.length} steps</Counter>}>
      <Body>
        <p className="m-0 font-serif text-[17px] leading-[1.55]">{a.problem}</p>
        <ol className="m-0 flex list-none flex-col p-0">
          {a.steps.slice(0, n).map((s, i) => (
            <li key={i} className="flex gap-3.5 border-t border-border py-3">
              <span className="grid size-6 flex-none place-items-center rounded-full bg-brand-forest text-md font-bold text-white">{i + 1}</span>
              <div className="flex min-w-0 flex-col gap-1">
                <strong>{s.title}</strong>
                <span className="font-code text-md break-words text-sap-900">{s.math}</span>
                <span className="text-text-dim">{s.why}</span>
              </div>
            </li>
          ))}
        </ol>
        <div className="flex flex-wrap gap-2">
          {n < a.steps.length && <button type="button" className="btn btn--primary" onClick={() => setShown(n + 1)} data-testid="artifact-example-next">Show next step</button>}
          {n > 1 && <button type="button" className="btn" onClick={() => setShown(1)} data-testid="artifact-example-restart">Start over</button>}
        </div>
      </Body>
    </Block>
  );
}

/** Code with the running line lit, the call stack as frames, and Step / Back. */
export function TraceView({ a }: { a: Of<"trace"> }) {
  const [at, setAt] = useState(0);
  const step = a.steps[at];
  const lines = a.code.split("\n");
  const deepest = Math.max(0, ...a.steps.map((s) => s.frames.length));
  return (
    <Block tone={KIND.trace.tone} glyph={KIND.trace.glyph} label="Step-through" testId="artifact-trace"
      actions={<Counter>Step {at + 1} of {a.steps.length}</Counter>}>
      <Body>
        <pre className="m-0 overflow-x-auto rounded-md border border-border bg-bg-subtle py-3 font-code text-md leading-[1.55]">
          {lines.map((l, i) => (
            <div key={i} className={cn("px-3.5 whitespace-pre", step?.line === i && "bg-[color-mix(in_srgb,var(--brand-forest)_12%,transparent)]")}>{l || " "}</div>
          ))}
        </pre>
        <Readouts items={[{ value: step?.frames.length ?? 0, note: "frames on the stack" }, { value: deepest, note: "deepest it gets" }]} />
        <div className="flex min-h-[160px] flex-col justify-end gap-1.5 rounded-md bg-bg-subtle p-3">
          {(step?.frames ?? []).map((f, i) => (
            <div key={i} className={cn("flex items-center gap-2.5 rounded-sm border bg-bg-panel px-3 py-2 text-md",
              f.state === "running" ? "border-accent" : f.state === "returned" ? "border-sap-200" : "border-border-strong text-text-dim")}>
              <code className="font-code">{f.call}</code>
              <span className="flex-1" />
              <span className={cn("chip", f.state === "returned" && "chip--accent")}>{f.state === "returned" ? `returns ${f.value ?? ""}`.trim() : f.state}</span>
            </div>
          ))}
        </div>
        {step && <span className="text-text-dim" role="status">{step.caption}</span>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn btn--primary" data-testid="artifact-trace-step" aria-disabled={at >= a.steps.length - 1} onClick={() => setAt((x) => Math.min(a.steps.length - 1, x + 1))}>Step</button>
          <button type="button" className="btn" data-testid="artifact-trace-back" aria-disabled={at === 0} onClick={() => setAt((x) => Math.max(0, x - 1))}>Back</button>
          <button type="button" className="btn" onClick={() => setAt(0)} data-testid="artifact-trace-restart">Start over</button>
        </div>
      </Body>
    </Block>
  );
}

/** Tracks of cells stepped through together (an array against a list), the
 *  steps each has taken, then the costs as the reader's comparison table. */
export function DiagramView({ a }: { a: Of<"diagram"> }) {
  const [at, setAt] = useState(0);
  const last = Math.max(0, ...a.tracks.map((t) => t.steps.length - 1));
  const counts = a.tracks.map((t) => Math.min(at, t.steps.length - 1) + 1);
  const best = Math.min(...counts);
  return (
    <div className="flex flex-col gap-3.5" data-testid="artifact-diagram">
      <Block tone={KIND.diagram.tone} glyph={KIND.diagram.glyph} label="Diagram">
        <Body>
          <Readouts items={a.tracks.map((t, i) => ({ value: counts[i], note: `steps for the ${t.label.toLowerCase()}`, win: at > 0 && counts[i] === best && counts.filter((c) => c === best).length === 1 }))} />
          {a.tracks.map((t) => {
            const s = t.steps[Math.min(at, t.steps.length - 1)];
            return (
              <div key={t.label} className="flex flex-col gap-2">
                <span className="label-micro">{t.label}</span>
                <div className="flex flex-wrap">
                  {s.cells.map((c, i) => (
                    <span key={i} className={cn("-mr-px grid size-[38px] place-items-center border font-code text-md font-semibold transition-colors",
                      c.on ? "relative z-[1] border-accent bg-accent-soft" : "border-border-strong bg-bg-panel")}>{c.label}</span>
                  ))}
                </div>
                <span className="text-md text-text-muted">{s.caption}</span>
              </div>
            );
          })}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn--primary" data-testid="artifact-diagram-step" aria-disabled={at >= last} onClick={() => setAt((x) => Math.min(last, x + 1))}>Step</button>
            <button type="button" className="btn" onClick={() => setAt(0)} data-testid="artifact-diagram-restart">Start over</button>
          </div>
        </Body>
      </Block>
      {a.rows.length > 0 && (
        <Block tone="plum" glyph={KIND.sheet.glyph} label="Comparison" title="What each one costs"><Comparison columns={a.columns} rows={a.rows} /></Block>
      )}
    </div>
  );
}

/** One page for the exam: takeaways, a comparison, and the traps from the student's own answers. */
export function SheetView({ a }: { a: Of<"sheet"> }) {
  return (
    <div className="flex flex-col gap-3.5" data-testid="artifact-sheet">
      <Takeaways items={a.takeaways} />
      {a.rows.length > 0 && <Block tone="plum" glyph={KIND.sheet.glyph} label="Comparison"><Comparison columns={a.columns} rows={a.rows} /></Block>}
      {a.traps.length > 0 && (
        <Block tone="err" glyph={KIND.mistakes.glyph} label="Common mistakes" title="From your own answers">
          <ol className="m-0 flex list-none flex-col p-0">
            {a.traps.map((t, i) => <NumberedRow key={i} n={i + 1}><strong>{t.title}</strong><span className="text-text-dim">{t.fix}</span></NumberedRow>)}
          </ol>
        </Block>
      )}
    </div>
  );
}
