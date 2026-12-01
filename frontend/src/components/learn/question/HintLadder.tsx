"use client";
// The question card's hints (design: Chat.dc.html, "Written check with hints"
// and "Worked example opened"). One Hint button walks the ladder — "Hint",
// "Hint 2", "Hint 3", "Show worked steps", then "No more hints" — and every
// step taken stays listed in the card. What the next answer can still earn is
// the card's credit chip (Full / Half / No credit), and a locked hint says why
// in the card's note line, with a countdown on the button when the only thing
// missing is time alone with the question.
//
// The costs, from the backend (learning/evidence.py::evidence_weight): a
// correct answer after hints H1–H3 counts half (WEIGHT_ASSISTED); after the
// worked steps (H4 and up, RUNG_NO_CREDIT_MIN) it counts nothing.
import React, { useCallback, useEffect, useState } from "react";

/** The first rung that shows worked steps (backend Rung.H4). */
export const WORKED_RUNG = 4;

export const HINT_LADDER_COPY = {
  locked: "Stay with it a little longer. Hints open after a real try.",
  stepsWarning: "Showing worked steps means this question won't raise your skill level.",
  noMore: "No more hints",
} as const;

export type HintStep = { rung: number; reply: string };

/** "0:32", "1:05". */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** The next step's button: "Hint", "Hint 2", … "Show worked steps" once the
 *  next rung is the worked steps, and "No more hints" after them. The server
 *  decides the rung; the label reads the one after the last it granted. */
export function nextHintLabel(steps: readonly HintStep[]): string {
  if (laddersEnd(steps)) return HINT_LADDER_COPY.noMore;
  if (nextIsWorkedSteps(steps)) return "Show worked steps";
  const hints = steps.filter((s) => s.rung < WORKED_RUNG).length;
  return hints === 0 ? "Hint" : `Hint ${hints + 1}`;
}

/** The worked steps are shown: the ladder has nothing left. */
export function laddersEnd(steps: readonly HintStep[]): boolean {
  return steps.some((s) => s.rung >= WORKED_RUNG);
}

/** What a right answer can still earn, for the card's credit chip. */
export function creditLabel(steps: readonly HintStep[]): string {
  if (laddersEnd(steps)) return "No credit";
  return steps.length > 0 ? "Half credit" : "Full credit";
}

export function nextIsWorkedSteps(steps: readonly HintStep[]): boolean {
  return (steps.at(-1)?.rung ?? 0) + 1 >= WORKED_RUNG;
}

/** Seconds left until `until` (a Date.now() time; null: no countdown). */
export function useCountdown(until: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (until === null) return;
    const id = window.setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= until) window.clearInterval(id);
    }, 250);
    return () => window.clearInterval(id);
  }, [until]);
  return until === null ? 0 : Math.max(0, (until - now) / 1000);
}

export type HintLadderView = { steps: HintStep[]; waitUntil: number | null };
type Kept = { questionHash: string | null; steps: HintStep[]; waitUntil: number | null };

/** The hints taken on the question on screen and the wait a locked hint
 *  owes, kept per question (another question starts empty). `view` is what
 *  the check card draws. */
export function useHintSteps(item: { question_hash: string } | null) {
  const questionHash = item?.question_hash ?? null;
  const [kept, setKept] = useState<Kept>({ questionHash, steps: [], waitUntil: null });
  const mine = kept.questionHash === questionHash ? kept : { questionHash, steps: [], waitUntil: null };
  const add = useCallback((rung: number | undefined, reply: string) => {
    setKept((prev) => {
      const steps = prev.questionHash === questionHash ? prev.steps : [];
      return { questionHash, steps: [...steps, { rung: rung ?? (steps.at(-1)?.rung ?? 0) + 1, reply }], waitUntil: null };
    });
  }, [questionHash]);
  const setWaitS = useCallback((seconds: number | null) => {
    setKept((prev) => ({
      questionHash,
      steps: prev.questionHash === questionHash ? prev.steps : [],
      waitUntil: seconds && seconds > 0 ? Date.now() + seconds * 1000 : null,
    }));
  }, [questionHash]);
  const view: HintLadderView = { steps: mine.steps, waitUntil: mine.waitUntil };
  return { view, add, setWaitS };
}

/** "Hint 1.", "Hint 2.", "Worked steps." — each step's label, in order. */
export function stepLabels(steps: readonly HintStep[]): string[] {
  const out: string[] = [];
  let hints = 0;
  for (const s of steps) {
    if (s.rung >= WORKED_RUNG) out.push("Worked steps.");
    else out.push(`Hint ${(hints += 1)}.`);
  }
  return out;
}

/** The steps taken, stacked (design `.x-hints`); the latest one is the
 *  card's `loop-hint-reply`. */
export function HintSteps({ steps }: { steps: readonly HintStep[] }) {
  if (steps.length === 0) return null;
  const labels = stepLabels(steps);
  return (
    <ol className="m-0 flex list-none flex-col gap-1.5 p-0" data-testid="loop-hint-ladder">
      {steps.map((s, i) => {
        const worked = s.rung >= WORKED_RUNG;
        const last = i === steps.length - 1;
        return (
          <li key={`${i}:${s.rung}`} data-rung={s.rung} data-testid={last ? "loop-hint-reply" : `loop-hint-step-${i}`}
            className={worked
              ? "rounded-md border border-dashed border-border bg-bg-soft px-2.5 py-2 text-md leading-normal"
              : "rounded-md bg-accent-soft px-2.5 py-2 text-md leading-normal"}>
            <strong className="font-semibold">{labels[i]}</strong> {s.reply}
          </li>
        );
      })}
    </ol>
  );
}
