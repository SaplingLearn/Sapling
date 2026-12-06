"use client";
// ExampleView: split out of LessonViews.tsx so each artifact view has its own file (owner, 2026-12-01).
// A worked example as the study guide reader draws one, made for the pane: the
// problem in the serif (its code set apart in the mono), a progress track, the
// steps revealed one at a time with the math beside the reason for it, a nudge
// to try the next step first, and the result once every step is out.
import type { Artifact, ExampleStep } from "./model";
import React, { useEffect, useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Icon } from "@/components/Icon";
import { useMotionPresets } from "@/lib/motion";
import { Block, conceptLabel, Counter, highlightLines } from "./Block";
import { KIND } from "./model";
import { LESSON_COPY } from "./lessonCopy";
import { isTex, texSymbols } from "./tex";
import { TexMath } from "./TexMath";
import s from "./example.module.css";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

export const EXAMPLE_COPY = {
  problem: "Problem",
  solution: "Solution",
  why: "Why",
  result: "Result",
  showAll: "Show all steps",
  code: "Code in the problem",
  upcoming: (k: number, total: number) => `Step ${k} of ${total}. Try it yourself before you show it.`,
};

/* ── text helpers ─────────────────────────────────────────────────────────── */

/** Where code starts in a one-line problem ("How many times …? for (i = 0; …) count++;"). */
const CODE_START = /(^|[.?:!]\s+)((?:for|while|if|def|function|return|int|void|public|let|const|var)\b[\s\S]*)$/;

/** The problem's prose and the code inside it, when it carries some. */
export function splitProblem(text: string): { prose: string; code: string | null } {
  const [first = "", ...rest] = text.split("\n");
  if (rest.some((l) => /[;(){}=]/.test(l))) return { prose: first.trim(), code: rest.join("\n").replace(/^\n+|\s+$/g, "") };
  const m = CODE_START.exec(text);
  const code = m?.[2] ?? "";
  if (!m || !/[;(){}]/.test(code)) return { prose: text, code: null };
  return { prose: text.slice(0, m.index + (m[1] ?? "").length).trim(), code: layoutCode(code.trim()) };
}

/** A brace-less one-liner of loops: one header per line, each body indented under it. */
export function layoutCode(code: string): string {
  if (code.includes("\n") || code.includes("{")) return code;
  let out = "";
  let depth = 0;
  let indent = 0;
  let header = false;
  for (let i = 0; i < code.length; i++) {
    const c = code.charAt(i);
    if (depth === 0 && /^(for|while|if)\s*\(/.test(code.slice(i)) && (i === 0 || /[\s;)]/.test(code.charAt(i - 1)))) header = true;
    if (c === "(") depth++;
    if (c === ")") depth--;
    out += c;
    if (c === ")" && depth === 0 && header && i < code.length - 1) {
      header = false;
      indent++;
      out += "\n" + "  ".repeat(indent);
      while (code.charAt(i + 1) === " ") i++;
    }
  }
  return out;
}

/** Names a line of math may use and still be set as math, not code. */
const MATH_WORDS = new Set(["O", "log", "lg", "ln", "max", "min", "sqrt", "Theta", "Omega"]);

/** Math (`n(n+1)/2`, `O(n^2)`) is set in the serif; anything code-like stays in the mono. */
export function isMath(text: string): boolean {
  if (/[[\]{};"'`]|==|!=|:=|\breturn\b/.test(text)) return false;
  return (text.match(/[A-Za-z_]\w*/g) ?? []).every((w) => w.length === 1 || MATH_WORDS.has(w));
}

const unwrap = (p: string) => p.replace(/^\((.*)\)$/, "$1");

/** Inline prose: `code` in the mono, `x^2` raised, a stray TeX command as its symbol. */
export function Inline({ text }: { text: string }) {
  return (
    <>
      {texSymbols(text).split(/`([^`]+)`/).map((part, i) =>
        i % 2 === 1 ? <code key={i} className={s.inlineCode}>{part}</code> : (
          <React.Fragment key={i}>
            {part.split(/\^(\([^)]*\)|\w+)/).map((bit, j) => (j % 2 === 1 ? <sup key={j}>{unwrap(bit)}</sup> : bit))}
          </React.Fragment>
        ))}
    </>
  );
}

/** One line of math, typeset: single-letter variables in italic, powers raised,
 *  a true minus, a centred ellipsis and a dot for times. */
export function Typeset({ text }: { text: string }) {
  const SYMBOL: Record<string, string> = { "...": "⋯", "*": "·", "-": "−" };
  return (
    <>
      {text.split(/(\^(?:\([^)]*\)|\w+)|\b[A-Za-z]\b|\.\.\.|\*|-)/).map((p, i) => {
        if (i % 2 === 0) return p;
        if (p.startsWith("^")) return <sup key={i}>{unwrap(p.slice(1))}</sup>;
        if (SYMBOL[p]) return SYMBOL[p];
        return MATH_WORDS.has(p) ? p : <i key={i}>{p}</i>;
      })}
    </>
  );
}

/* ── pieces ───────────────────────────────────────────────────────────────── */

function Problem({ text, id }: { text: string; id: string }) {
  const { prose, code } = splitProblem(text);
  return (
    <section className={s.problem} aria-labelledby={id}>
      <h3 id={id} className={`label-micro ${s.label}`}>{EXAMPLE_COPY.problem}</h3>
      {prose && <p className={s.prose}><Inline text={prose} /></p>}
      {code && (
        // A long line scrolls at 360px: the region is focusable, and named.
        <pre className={s.code} tabIndex={0} role="region" aria-label={EXAMPLE_COPY.code} data-testid="artifact-example-code">
          {/* highlight.js escapes the code; the only markup is its own spans */}
          <code dangerouslySetInnerHTML={{ __html: highlightLines(code).join("\n") }} />
        </pre>
      )}
    </section>
  );
}

/** One segment per step: done in forest, the current one in the kind's rose. */
function Track({ shown, total }: { shown: number; total: number }) {
  const state = (i: number) => (i < shown - 1 || shown === total ? "done" : i === shown - 1 ? "current" : "todo");
  return (
    <span className={s.track} aria-hidden="true">
      {Array.from({ length: total }, (_, i) => <span key={i} className={s.seg} data-state={state(i)} />)}
    </span>
  );
}

/** How a step's working is set: LaTeX typeset, plain math in the serif, code in the mono. */
export function workingKind(math: string): "tex" | "math" | "code" {
  if (isTex(math)) return "tex";
  return isMath(math) ? "math" : "code";
}

function Working({ math }: { math: string }) {
  const kind = workingKind(math);
  return (
    <div className={s.math} data-kind={kind} data-testid="artifact-example-math">
      {kind === "tex" ? <TexMath tex={math} />
        : kind === "math" ? <><span aria-hidden="true"><Typeset text={math} /></span><span className="sr-only">{math}</span></>
        : math}
    </div>
  );
}

function Step({ step, i }: { step: ExampleStep; i: number }) {
  return (
    <>
      <span className={s.num} aria-hidden="true">{i + 1}</span>
      <div className={s.stepBody}>
        <h4 className={s.stepTitle}><span className="sr-only">Step {i + 1}: </span>{step.title}</h4>
        <div className={s.work}>
          {step.math && <Working math={step.math} />}
          {step.why && <p className={s.why}><span className={s.whyLabel}>{EXAMPLE_COPY.why}</span><Inline text={step.why} /></p>}
        </div>
      </div>
    </>
  );
}

/** The study guide reader's worked example, in the pane: revealed one step at a time. */
export function ExampleView({ a }: { a: Of<"example"> }) {
  const [shown, setShown] = useState(1);
  const total = a.steps.length;
  const n = Math.min(shown, total);
  const done = n >= total;
  const m = useMotionPresets();
  const id = useId();
  const resultRef = useRef<HTMLDivElement>(null);
  const restartRef = useRef<HTMLButtonElement>(null);
  const revealed = useRef(false);
  // The last step takes the Next button away: hand focus to the result.
  useEffect(() => {
    if (done && revealed.current) (resultRef.current ?? restartRef.current)?.focus();
  }, [done]);
  const reveal = (to: number) => { revealed.current = true; setShown(to); };
  return (
    <Block tone={KIND.example.tone} icon={KIND.example.icon} label="Worked example" name={`Worked example: ${a.title}`} concept={conceptLabel(a.topic, a.title)} testId="artifact-example"
      actions={<Counter>{n} of {total} steps</Counter>}>
      <div className={s.root}>
        <Problem text={a.problem} id={`${id}-problem`} />
        <section className={s.problem} aria-labelledby={`${id}-solution`}>
          <div className={s.solutionHead}>
            <h3 id={`${id}-solution`} className={`label-micro ${s.label}`}>{EXAMPLE_COPY.solution}</h3>
            <Track shown={n} total={total} />
          </div>
          <ol className={s.steps} aria-live="polite">
            <AnimatePresence initial={false}>
              {a.steps.slice(0, n).map((step, i) => (
                <motion.li key={i} {...m.fadeUp} className={s.step} data-current={i === n - 1 && !done ? "true" : undefined}
                  data-testid={`artifact-example-step-${i}`}>
                  <Step step={step} i={i} />
                </motion.li>
              ))}
            </AnimatePresence>
            {!done && (
              <li className={s.upcoming} data-testid="artifact-example-upcoming">
                <span className={s.upcomingNum} aria-hidden="true">{n + 1}</span>
                <span className={s.upcomingText}>{EXAMPLE_COPY.upcoming(n + 1, total)}</span>
              </li>
            )}
          </ol>
        </section>
        {a.result && done && (
          <motion.div {...m.fadeUp} ref={resultRef} tabIndex={-1} role="status" className={s.result}>
            <span className={s.resultIcon} aria-hidden="true"><Icon name="check" size={15} /></span>
            <div className={s.resultBody}>
              <h3 className={s.resultLabel}>{EXAMPLE_COPY.result}</h3>
              <p className={s.resultText} data-testid="artifact-example-result"><Inline text={a.result} /></p>
            </div>
          </motion.div>
        )}
        <div className={s.actions}>
          {!done && <button type="button" className="btn btn--primary" onClick={() => reveal(n + 1)} data-testid="artifact-example-next">{LESSON_COPY.next}</button>}
          {total - n > 1 && <button type="button" className="btn btn--ghost" onClick={() => reveal(total)} data-testid="artifact-example-all">{EXAMPLE_COPY.showAll}</button>}
          {n > 1 && <button ref={restartRef} type="button" className="btn" onClick={() => { revealed.current = false; setShown(1); }} data-testid="artifact-example-restart">{LESSON_COPY.restart}</button>}
        </div>
      </div>
    </Block>
  );
}
