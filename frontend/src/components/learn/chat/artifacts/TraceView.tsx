"use client";
// TraceView: the step-through. Code with line numbers and the running line lit,
// the call stack drawn as frames, the step's caption, and Back / Step / Start
// over (arrow keys too). Laid out by the CONTAINER: code beside the stack when
// the pane is wide, one above the other when it is narrow. The kind's hue
// (Thumb.tsx HUE.trace, teal) marks what is running now.
import type { Artifact } from "./model";
import React, { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { cn } from "@/lib/cn";
import { useMotionPresets } from "@/lib/motion";
import { Icon } from "@/components/Icon";
import { Block, conceptLabel, Counter, highlightLines } from "./Block";
import { KIND } from "./model";
import { LESSON_COPY } from "./lessonCopy";
import codeCss from "./code.module.css";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;
type Frame = Of<"trace">["steps"][number]["frames"][number];

/** The view's own copy (lessonCopy.ts holds what it shares with the other lessons). */
export const TRACE_COPY = {
  intro: "Nothing has run yet. Press Step to run the first line and watch the stack.",
  code: "Code",
  codeScroll: "Code, scrolls sideways",
  stack: "Call stack",
  stackList: "Call stack, newest call on top",
  progress: "Steps",
  goTo: (k: number) => `Go to step ${k}`,
  where: (k: number, line: number) => `Step ${k} · line ${line + 1}`,
  ready: "Ready",
  done: "Done",
  depth: (n: number, deepest: number) => `${n} ${n === 1 ? "frame" : "frames"} · deepest ${deepest}`,
  keys: "to move while a control has focus",
};

/** A frame's chip: what it returned, what it waits on, or that it runs. */
function frameLabel(f: Frame, under?: { call: string }): string {
  if (f.state === "returned") return `returns ${f.value ?? ""}`.trim();
  if (f.state === "waiting" && under) return `waiting on ${under.call}`;
  return f.state;
}

/** The kind's teal mixed into the panel (a wash) and toward ink (text, AA on the wash). */
const TEAL_WASH = "bg-[color-mix(in_srgb,var(--c-teal)_10%,var(--bg-panel))]";
const TEAL_INK = "text-[color-mix(in_srgb,var(--c-teal)_80%,var(--ink-900))]";
const TEAL_BAR = "shadow-[inset_--spacing(0.75)_0_0_var(--c-teal)]";
const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-c-teal";

/** One line of code: its number (pinned while the code scrolls sideways), the
 *  code as written (never wrapped, so its indentation holds), and its tag after it. */
function CodeLine({ html, n, on, tag }: { html: string; n: number; on: boolean; tag?: string }) {
  return (
    <div data-lit={on ? "true" : undefined} aria-current={on ? "step" : undefined}
      className={cn("flex min-h-[1.6em] items-center gap-x-3 pr-3.5 whitespace-pre transition-colors duration-150 motion-reduce:transition-none",
        on && TEAL_WASH)}>
      <span aria-hidden="true" data-testid="trace-line-number"
        className={cn("mono sticky left-0 z-(--z-raised) flex w-10 flex-none items-center justify-end gap-1 self-stretch pr-1 text-sm select-none",
          on ? cn(TEAL_INK, TEAL_WASH, TEAL_BAR, "font-bold") : "bg-bg-subtle text-text-muted")}>
        {on && <Icon name="art-play" size={9} />}
        {n + 1}
      </span>
      {/* highlight.js escapes the code; the only markup is its own spans */}
      <span className="flex-none" dangerouslySetInnerHTML={{ __html: html || " " }} />
      {tag && (
        <span data-testid={`code-tag-${n}`}
          className="my-0.5 ml-auto inline-flex h-5 flex-none items-center rounded-full bg-sap-100 px-2 font-sans text-sm font-bold whitespace-nowrap text-brand-forest">
          {tag}
        </span>
      )}
    </div>
  );
}

/** The code, numbered, the running line lit; a tagged line carries its tag. */
function TraceCode({ code, lit, tags }: { code: string; lit: number | null; tags?: Record<string, string> }) {
  const lines = useMemo(() => highlightLines(code), [code]);
  return (
    <section aria-label={TRACE_COPY.code} className="flex min-w-0 flex-col gap-2">
      <h3 className="label-micro m-0">{TRACE_COPY.code}</h3>
      {/* scrolls sideways on a narrow pane, so it is focusable and named */}
      <div tabIndex={0} role="region" aria-label={TRACE_COPY.codeScroll} data-trace-scroll=""
        className={cn(codeCss.code, "overflow-x-auto rounded-md border border-border bg-bg-subtle py-2.5 font-code text-md leading-[1.6]", FOCUS)}>
        <div className="flex w-max min-w-full flex-col">
          {lines.map((html, i) => <CodeLine key={i} html={html} n={i} on={lit === i} tag={tags?.[String(i)]} />)}
        </div>
      </div>
    </section>
  );
}

const FRAME_TONE: Record<Frame["state"], { box: string; chip: string }> = {
  running: { box: cn("border-c-teal font-bold text-text", TEAL_WASH, TEAL_BAR), chip: cn("border-transparent bg-[color-mix(in_srgb,var(--c-teal)_16%,var(--bg-panel))]", TEAL_INK) },
  waiting: { box: "border-dashed border-border-strong bg-bg-panel text-text-dim", chip: "" },
  returned: { box: "border-sap-200 bg-sap-50 text-text", chip: "chip--accent" },
};

/** What has come back so far, one chip per call. */
function Returned({ frames }: { frames: Frame[] }) {
  if (frames.length === 0) return null;
  return (
    <div className="flex flex-col gap-1.5 pt-1">
      <span className="label-micro">{LESSON_COPY.returned}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {frames.map((f) => <span key={f.call} className="chip chip--accent font-code">{f.call}{f.value ? ` = ${f.value}` : ""}</span>)}
      </div>
    </div>
  );
}

/** The call stack: newest call on top, a floor under the first one. Its box is
 *  as tall as the deepest the stack gets, so stepping never moves the page. */
function TraceStack({ frames, deepest, returned }: { frames: Frame[]; deepest: number; returned: Frame[] }) {
  const m = useMotionPresets();
  const shown = frames.map((f, i) => ({ f, under: frames[i + 1] })).reverse();
  return (
    <section aria-label={TRACE_COPY.stack} className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h3 className="label-micro m-0">{TRACE_COPY.stack}</h3>
        <span className="mono text-sm text-text-muted">{TRACE_COPY.depth(frames.length, deepest)}</span>
      </div>
      <div style={{ "--deep": Math.max(deepest, 1) } as React.CSSProperties}
        className="flex min-h-[calc(var(--deep)*var(--spacing)*11.5+var(--spacing)*7)] flex-col justify-end overflow-hidden rounded-md border border-border bg-bg-subtle px-2.5 pt-2.5">
        {frames.length === 0 && <p className="m-0 my-auto px-2 py-3 text-center text-md text-text-muted">{LESSON_COPY.empty}</p>}
        <ol aria-label={TRACE_COPY.stackList} className="m-0 flex list-none flex-col gap-1.5 p-0">
          <AnimatePresence initial={false}>
            {shown.map(({ f, under }) => (
              <motion.li key={f.call} layout="position" {...m.fadeUp} data-state={f.state}
                className={cn("flex min-h-10 min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1 rounded-sm border px-3 py-1.5 text-md", FRAME_TONE[f.state].box)}>
                <code className="mr-auto min-w-0 font-code [overflow-wrap:anywhere]">{f.call}</code>
                <span className={cn("chip flex-none whitespace-nowrap", FRAME_TONE[f.state].chip)}>
                  {f.state === "returned" && <span aria-hidden="true">↩</span>}
                  {frameLabel(f, under)}
                </span>
              </motion.li>
            ))}
          </AnimatePresence>
        </ol>
        {/* the floor the first call sits on */}
        <div aria-hidden="true" className="-mx-2.5 mt-2.5 h-1 bg-border-strong" />
      </div>
      <Returned frames={returned} />
    </section>
  );
}

/** One segment per step: where you are, and a way to jump to any step. */
function StepRail({ at, total, go }: { at: number; total: number; go: (k: number) => void }) {
  return (
    <nav aria-label={TRACE_COPY.progress} className="flex min-w-28 flex-[1_1_--spacing(40)] items-center gap-1">
      {Array.from({ length: total }, (_, i) => i + 1).map((k) => (
        <button key={k} type="button" aria-label={TRACE_COPY.goTo(k)} aria-current={k === at ? "step" : undefined} onClick={() => go(k)}
          className={cn("group flex h-6 min-w-1 flex-1 items-center rounded-xs", FOCUS)}>
          <span className={cn("h-1.5 w-full rounded-full transition-colors duration-150 motion-reduce:transition-none",
            k === at ? "bg-c-teal" : k < at ? "bg-[color-mix(in_srgb,var(--c-teal)_40%,var(--bg-panel))]" : "bg-border group-hover:bg-border-strong")} />
        </button>
      ))}
    </nav>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="inline-grid h-5 min-w-5 place-items-center rounded-xs border border-border-strong bg-bg-panel px-1 font-sans text-sm text-text-dim">{children}</kbd>;
}

/** Arrow keys step while focus is anywhere in the view; Home / End jump. */
const KEYS: Record<string, (at: number, last: number) => number> = {
  ArrowRight: (at, last) => Math.min(last, at + 1),
  ArrowDown: (at, last) => Math.min(last, at + 1),
  ArrowLeft: (at) => Math.max(0, at - 1),
  ArrowUp: (at) => Math.max(0, at - 1),
  Home: () => 0,
  End: (_at, last) => last,
};

function keyMove(e: React.KeyboardEvent): ((at: number, last: number) => number) | null {
  const move = KEYS[e.key];
  if (!move || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return null;
  // the code box scrolls sideways with left / right; leave those to it
  const inCode = (e.target as HTMLElement).closest?.("[data-trace-scroll]");
  if (inCode && (e.key === "ArrowLeft" || e.key === "ArrowRight")) return null;
  return move;
}

/** Back, Step and Start over; Step leads until the end, then Start over does. */
function Controls({ at, last, set }: { at: number; last: number; set: React.Dispatch<React.SetStateAction<number>> }) {
  const done = at >= last;
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className="btn" data-testid="artifact-trace-back" aria-disabled={at === 0} onClick={() => set((x) => Math.max(0, x - 1))}>
        <span aria-hidden="true" className="contents"><Icon name="chev-left" size={14} /></span>{LESSON_COPY.back}
      </button>
      <button type="button" className={cn("btn", !done && "btn--primary")} data-testid="artifact-trace-step" aria-disabled={done} onClick={() => set((x) => Math.min(last, x + 1))}>
        {LESSON_COPY.step}<span aria-hidden="true" className="contents"><Icon name="chev" size={14} /></span>
      </button>
      <button type="button" className={cn("btn", done && "btn--primary")} onClick={() => set(0)} data-testid="artifact-trace-restart">{LESSON_COPY.restart}</button>
    </div>
  );
}

/** What this step does, in reading type. A live region, so a screen reader hears each step. */
function Caption({ at, last, step }: { at: number; last: number; step: Of<"trace">["steps"][number] | null }) {
  return (
    <div className={cn("flex flex-col gap-1.5 rounded-md border-l-[length:--spacing(0.75)] px-4 py-3",
      step ? "border-c-teal bg-[color-mix(in_srgb,var(--c-teal)_6%,var(--bg-panel))]" : "border-border-strong bg-bg-subtle")}>
      <span className={cn("label-micro", step && TEAL_INK)}>
        {step ? TRACE_COPY.where(at, step.line) : TRACE_COPY.ready}{at >= last && step ? ` · ${TRACE_COPY.done}` : ""}
      </span>
      <p role="status" className={cn("body-serif m-0 text-lg", step ? "text-text" : "text-text-dim")}>{step ? step.caption : TRACE_COPY.intro}</p>
    </div>
  );
}

/** Code with the running line lit, the call stack as frames, and Step / Back.
 *  It starts before the first call, with an empty stack. */
export function TraceView({ a }: { a: Of<"trace"> }) {
  // 0 = not started; k = after step k
  const [at, setAt] = useState(0);
  const last = a.steps.length;
  const step = at > 0 ? a.steps[at - 1] : null;
  const deepest = Math.max(0, ...a.steps.map((s) => s.frames.length));
  const returned = a.steps.slice(0, at).flatMap((s) => s.frames.filter((f) => f.state === "returned"))
    .filter((f, k, all) => all.findIndex((g) => g.call === f.call) === k);

  const onKeyDown = (e: React.KeyboardEvent) => {
    const move = keyMove(e);
    if (!move) return;
    e.preventDefault();
    setAt((x) => move(x, last));
  };

  return (
    <Block tone={KIND.trace.tone} icon={KIND.trace.icon} label="Step-through" name={`Step-through: ${a.title}`} concept={conceptLabel(a.topic, a.title)} testId="artifact-trace"
      actions={<Counter>{at === 0 ? LESSON_COPY.notStarted : `Step ${at} of ${last}`}</Counter>}>
      {/* the keys bubble here from any control inside */}
      <div className="@container" onKeyDown={onKeyDown}>
        <div className="flex flex-col gap-4 p-4 @md:gap-5 @md:p-5">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
            <Controls at={at} last={last} set={setAt} />
            <StepRail at={at} total={last} go={setAt} />
          </div>
          <Caption at={at} last={last} step={step} />
          <div className="grid gap-5 @min-[42rem]:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
            <TraceCode code={a.code} lit={step?.line ?? null} tags={a.tags} />
            <TraceStack frames={step?.frames ?? []} deepest={deepest} returned={returned} />
          </div>
          <p className="m-0 hidden flex-wrap items-center gap-1.5 text-sm text-text-muted @md:flex">
            <Kbd>←</Kbd><Kbd>→</Kbd><span>or</span><Kbd>Home</Kbd><Kbd>End</Kbd><span>{TRACE_COPY.keys}</span>
          </p>
        </div>
      </div>
    </Block>
  );
}
