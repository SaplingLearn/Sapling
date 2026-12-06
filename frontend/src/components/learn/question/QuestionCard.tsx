"use client";
// One question card for the answers the Tutor asks for in a card: the
// check-in, the prequestion, the self-explanation and Study's review (design:
// Chat.dc.html's `card x-q`). A check is drawn as a tutor turn instead
// (learn/CheckCard.tsx), but shares this file's actions row and note. The card reads, top to bottom:
//
//   [Graded | Not graded] meta ………… [credit]     the head row (its heading)
//   The question, in the serif                      the prompt
//   the answer (options, hints …)                   children
//   [How sure?] ……… [Hint] [I don't know] [Submit]  QuestionActions
//
// - graded / not graded: the chip says which.
// - nested: an ungraded sub-section inside another card (a dashed box, h3).
// - bare: the question of a panel that is already a card (Study's review
//   queue, the retention check), with no frame of its own.
//
// Every field has a visible label (never a placeholder or an aria-label
// alone), and ⌘/Ctrl+Enter submits.
import React, { createContext, useContext, useId } from "react";
import { motion } from "framer-motion";
import { useMotionPresets } from "@/lib/motion";
import { LOOP_ANSWER_MAX } from "@/lib/inputLimits";
import { cn } from "@/lib/cn";
import { FIELD_CLASS } from "../loopShared";

/** The chip of a card whose answer never counts, and of one that does. */
export const NOT_GRADED = "Not graded";
export const GRADED = "Graded";
/** The one-sentence "why" an `mc_reason` answer carries (Study's review card). */
export const REASON_LABEL = "In one sentence: why?";
/** The graded verb, its busy label and the opt-out: one word each, everywhere. */
export const SUBMIT_ANSWER = "Submit";
export const CHECKING = "Checking…";
export const DONT_KNOW = "I don't know";

type QuestionIds = { headingId: string; promptId: string; fieldId: (name: string) => string };
const IdsContext = createContext<QuestionIds | null>(null);

/** The card's ids: its heading, its question (which fields are described by)
 *  and a stable id per field. */
export function useQuestionIds(): QuestionIds {
  const ids = useContext(IdsContext);
  if (!ids) throw new Error("useQuestionIds is for a QuestionCard's children");
  return ids;
}

type DataAttrs = { [key: `data-${string}`]: string | number | undefined };

export type QuestionCardProps = {
  graded: boolean;
  /** Inside another card: a dashed sub-section with an h3, not a card with an h2. */
  nested?: boolean;
  /** No frame: the question of a panel that is already a card (an h3). */
  bare?: boolean;
  /** A lighter, skippable ask (wf-verdict note 3): a dashed card, its
   *  question in the body face. */
  dashed?: boolean;
  /** The line beside the chip ("Check-in · 2", the concept, "Quick guess"). */
  meta: React.ReactNode;
  /** The head row's right end: the credit this answer can still earn. */
  credit?: string | null;
  /** The head row's right end, after the credit (a Skip). */
  headAction?: React.ReactNode;
  /** The question. */
  prompt: React.ReactNode;
  promptTestId?: string;
  /** The prompt's element id, when something outside the card is described
   *  by it (the composer, for a question answered there). */
  promptId?: string;
  /** Under the question, before the answer (e.g. the withheld-figure line). */
  afterPrompt?: React.ReactNode;
  /** The head (meta, question, afterPrompt) as one element with its own
   *  test id and data, for a surface whose tests find the question by it. */
  head?: { testId: string } & DataAttrs;
  testId?: string;
  data?: DataAttrs;
  /** False: appear without the rise-in (a card already on screen). */
  animateIn?: boolean;
  sectionRef?: React.Ref<HTMLElement>;
  className?: string;
  /** The answer; a function gets the card's ids (an option list is
   *  labelled by the question: `ids.promptId`). */
  children: React.ReactNode | ((ids: QuestionIds) => React.ReactNode);
};

const SHAPE = {
  card: "card flex min-w-0 flex-col gap-3.5 px-4.5 py-4",
  nested: "flex flex-col gap-3 rounded-md border border-dashed border-border-strong bg-bg-panel px-3.5 py-3",
  bare: "flex min-w-0 flex-col gap-3.5",
  dashed: "flex min-w-0 flex-col gap-3 rounded-lg border border-dashed border-border-strong bg-bg-panel px-4.5 py-3.5",
} as const;

const PROMPT = {
  card: "m-0 whitespace-pre-wrap font-serif text-xl font-semibold leading-[1.4] text-text [overflow-wrap:anywhere]",
  nested: "m-0 whitespace-pre-wrap text-base leading-normal text-text",
} as const;

/** The card's frame and its question's type, by kind. */
function lookOf(bare: boolean, nested: boolean, dashed: boolean) {
  const shape = bare ? SHAPE.bare : nested ? SHAPE.nested : dashed ? SHAPE.dashed : SHAPE.card;
  const promptClass = nested || dashed ? PROMPT.nested : PROMPT.card;
  return { shape, promptClass };
}

export function QuestionCard({
  graded, nested = false, bare = false, dashed = false, meta, credit, headAction, prompt, promptTestId, promptId, afterPrompt, head, testId, data,
  animateIn = true, sectionRef, className, children,
}: QuestionCardProps) {
  const base = useId();
  const ids: QuestionIds = {
    headingId: `${base}-heading`,
    promptId: promptId ?? `${base}-prompt`,
    fieldId: (name) => `${base}-${name}`,
  };
  const m = useMotionPresets();
  const Heading = nested || bare ? "h3" : "h2";
  const { testId: headTestId, ...headData } = head ?? { testId: undefined };
  const { shape, promptClass } = lookOf(bare, nested, dashed);
  const promptEl = <p id={ids.promptId} data-testid={promptTestId} className={promptClass}>{prompt}</p>;
  const body = typeof children === "function" ? children(ids) : children;
  return (
    <IdsContext.Provider value={ids}>
      <motion.section
        {...m.fadeUp}
        initial={animateIn ? m.fadeUp.initial : false}
        ref={sectionRef}
        aria-labelledby={ids.headingId}
        data-testid={testId}
        data-graded={graded ? "true" : "false"}
        {...data}
        className={cn(shape, className)}
      >
        <div className="flex flex-col gap-3.5" data-testid={headTestId} {...(head ? headData : {})}>
          <div className="flex items-center gap-2">
            <Heading id={ids.headingId} className="m-0 flex min-w-0 items-center gap-2 text-sm font-normal text-text-muted">
              <span className={graded ? "chip chip--accent" : "chip"}>{graded ? GRADED : NOT_GRADED}</span>
              <span className="sr-only">, </span>
              <span className="min-w-0 truncate">{meta}</span>
            </Heading>
            <span className="flex-1" />
            {credit && <span className="chip" data-testid="question-credit">{credit}</span>}
            {headAction}
          </div>
          {promptEl}
          {afterPrompt}
        </div>
        {body}
      </motion.section>
    </IdsContext.Provider>
  );
}

export type AnswerFieldProps = {
  /** The visible label, which is also the field's accessible name. */
  label: string;
  /** A stable name for the field's id within the card. */
  name: string;
  testId: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  /** A one-line input (a reason) rather than a textarea. */
  singleLine?: boolean;
  rows?: number;
  /** The field a new question focuses (`data-answer-start`). */
  start?: boolean;
  /** Described by the question (default), so a screen reader reads it on focus. */
  describedByPrompt?: boolean;
  placeholder?: string;
  /** ⌘/Ctrl+Enter. */
  onSubmit?: () => void;
  inputRef?: React.Ref<HTMLTextAreaElement>;
};

export function AnswerField({
  label, name, testId, value, onChange, disabled, singleLine = false, rows = 2, start = false, describedByPrompt = true, placeholder, onSubmit, inputRef,
}: AnswerFieldProps) {
  const { promptId, fieldId } = useQuestionIds();
  const id = fieldId(name);
  const common = {
    id,
    "data-testid": testId,
    maxLength: LOOP_ANSWER_MAX,
    ...(start ? { "data-answer-start": "" } : {}),
    "aria-describedby": describedByPrompt ? promptId : undefined,
    className: FIELD_CLASS,
    placeholder,
    value,
    disabled,
    onKeyDown: (e: React.KeyboardEvent) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) onSubmit?.();
    },
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label className="label-micro text-sm" htmlFor={id}>{label}</label>
      {singleLine
        ? <input {...common} onChange={(e) => onChange(e.target.value)} />
        : <textarea {...common} ref={inputRef} rows={rows} onChange={(e) => onChange(e.target.value)} />}
    </div>
  );
}

export type QuestionActionsProps = {
  /** The card's one primary action, last on the row. Absent: the answer is
   *  sent from the composer (a written answer). */
  submit?: { label: string; busyLabel?: string; busy?: boolean; disabled: boolean; onClick: () => void; testId: string; answerStart?: boolean };
  /** "I don't know", "No idea", "Skip": always there, never graded as wrong. */
  optOut?: { label: string; disabled?: boolean; onClick: () => void; testId: string };
  /** The row's left end: "How sure?". */
  leading?: React.ReactNode;
  /** Before the opt-out (the Hint button). */
  children?: React.ReactNode;
  /** The design's small buttons (default), or full-size ones. */
  size?: "sm" | "md";
};

/** The card's foot row (design `.x-qfoot`): How sure? on the left, then the
 *  help, the opt-out and the primary action on the right, all small buttons. */
export function QuestionActions({ submit, optOut, leading, children, size = "sm" }: QuestionActionsProps) {
  const sm = size === "sm" ? " btn--sm" : "";
  return (
    <div className="flex flex-wrap items-center gap-2">
      {leading}
      <span className="flex-1" />
      {children}
      {optOut && (
        <button
          type="button"
          data-testid={optOut.testId}
          className={`btn${sm} btn--ghost`}
          disabled={optOut.disabled}
          onClick={optOut.onClick}
        >
          {optOut.label}
        </button>
      )}
      {submit && (
        <button
          type="button"
          data-testid={submit.testId}
          {...(submit.answerStart ? { "data-answer-start": "" } : {})}
          className={`btn${sm} btn--primary`}
          disabled={submit.disabled}
          onClick={submit.onClick}
        >
          {submit.busy && submit.busyLabel ? submit.busyLabel : submit.label}
        </button>
      )}
    </div>
  );
}

/** A muted line under the foot row (design `.x-note`). */
export function QuestionNote({ children, testId, live = false, reason }: {
  children: React.ReactNode;
  testId?: string;
  live?: boolean;
  /** A machine-readable cause (`data-reason`), e.g. a denied hint's `denied`. */
  reason?: string;
}) {
  return (
    <p data-testid={testId} data-reason={reason} role={live ? "status" : undefined} className="m-0 text-sm leading-normal text-text-muted">
      {children}
    </p>
  );
}
