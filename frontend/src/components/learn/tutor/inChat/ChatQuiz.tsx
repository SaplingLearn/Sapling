"use client";
// A quiz taken in the conversation (the owner's "Tutor artifacts: what goes
// where", 2026-12-06: things you answer live in the chat). It is the quiz's
// own session (lib/quiz/useQuizSession, embedded), so each answer is graded,
// saved to Quiz and moves the concept's mastery exactly as on /quiz; only the
// look is the chat's, the way a check reads (CheckCard):
//
//   ✓ Quiz · Recursion · 2 of 5                 a quiet label, the trail's style
//   Why does the base case stop?                the question, in the tutor's type
//   (A) …  (B) …                                its options, or the kit to answer on
//   How sure? ………………………………………… Submit           the row, as a check's
//
// A written question is answered in the composer (composerClaim), as a
// written check is. Each answered question stays as the record (the pick
// marked, the right row marked after a miss; a typed answer as the student's
// own message), with the check's verdict lines under it: "Right" or "Not
// quite", then the why.
// A practice set marks each answer as it is given; the plan's practice exam
// (`mode` exam) holds every verdict to the end. Then one short summary turn
// with "Review in Quiz".
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { BUBBLE, TUTOR_ROW, TutorMark, USER_BUBBLE } from "@/components/chat/ChatPanel";
import { TRAIL_LINE } from "@/components/chat/ActivityTrail";
import { buildQuizHref, type EntryRequest } from "@/lib/quiz/source";
import type { QuizItem, QuizSession } from "@/lib/quiz/types";
import { useQuizSession, type QuizSessionHandle } from "@/lib/quiz/useQuizSession";
import { AnswerFieldFor } from "@/components/quiz/question/AnswerField";
import { itemView, primaryButton } from "@/components/quiz/question/questionView";
import { ConfidenceControl } from "../../ConfidenceControl";
import { OptionList } from "../../OptionList";
import { modalOpen } from "../../modalOpen";
import { focusAnswerStart } from "../../loopShared";
import { CHECKING, QuestionActions, SUBMIT_ANSWER } from "../../question/QuestionCard";
import { TURN_ACTIONS_ROW } from "../../TeachActions";
import { Verdict } from "../../verdict/VerdictCard";
import { SectionAction } from "../SectionAction";
import { useClaimComposer, useRunOpen } from "./composerClaim";
import { CHAT_QUIZ_COPY, summaryLines, typedInComposer, verdictLines, writtenAnswerOf, type ChatQuizMode, type ChatQuizRun } from "./chatQuizModel";

/** "✓ Quiz · Recursion · 2 of 5": what the turn is, in the activity trail's quiet style. */
function QuizLabel({ id, mode, concept, count }: { id?: string; mode: ChatQuizMode; concept: string; count?: string }) {
  const part = (text: string) => <><span className="sr-only">, </span><span aria-hidden>·</span><span className="min-w-0 truncate">{text}</span></>;
  return (
    <h2 id={id} className={cn(TRAIL_LINE, "m-0 font-normal")}>
      <span aria-hidden className="grid size-3.5 shrink-0 place-items-center"><Icon name="check" size={14} /></span>
      <span className="shrink-0">{CHAT_QUIZ_COPY.label[mode]}</span>
      {concept && part(concept)}
      {count && part(count)}
    </h2>
  );
}

/** A quiet status line (the questions being written). */
export function QuizStatus({ text, testId }: { text: string; testId: string }) {
  return (
    <div role="status" data-testid={testId} className={TRAIL_LINE}>
      <span aria-hidden className="grid size-3.5 shrink-0 place-items-center"><Icon name="sparkle" size={14} /></span>
      <span className="truncate">{text}</span>
    </div>
  );
}

const letterOf = (item: QuizItem, index: number | null) => (index === null ? "" : item.question.options[index]?.label ?? "");

/** A verdict, as a check's reads (verdict/VerdictCard.tsx): "Right" or
 *  "Not quite", then the muted lines (a written miss's answer, the why). */
function QuizVerdict({ item, concept }: { item: QuizItem; concept: string }) {
  const lines = verdictLines(item);
  if (!lines) return null;
  return (
    <div data-testid="chat-quiz-verdict" data-correct={lines.correct ? "true" : "false"}>
      <Verdict verdict={lines.correct ? "correct" : "incorrect"} concept={concept || "this concept"} held={false}>
        {lines.notes.map((n, i) => <p key={i} className="m-0">{n}</p>)}
      </Verdict>
    </div>
  );
}

/** An answered question: the stem, what was answered (a written answer as
 *  the student's own message), and (once it may be shown) the verdict. */
function QuestionRecord({ item, mode, concept, count, showVerdict }: {
  item: QuizItem; mode: ChatQuizMode; concept: string; count: string; showVerdict: boolean;
}) {
  const ids = useId();
  const written = writtenAnswerOf(item);
  const mc = item.question.type === "multiple_choice" || !item.question.type;
  const v = showVerdict ? item.verdict : null;
  const verdict = showVerdict && <QuizVerdict item={item} concept={concept} />;
  return (
    <>
      <section aria-labelledby={`${ids}-l`} data-testid="chat-quiz-record" data-index={item.index} className={cn(TUTOR_ROW, "w-full")}>
        <TutorMark />
        <QuizLabel id={`${ids}-l`} mode={mode} concept={concept} count={count} />
        <p id={`${ids}-q`} className={cn(BUBBLE, "m-0 whitespace-pre-wrap")}>{item.question.question}</p>
        {mc && item.question.options.length > 0 && (
          <OptionList options={item.question.options.map((o) => ({ letter: o.label, text: o.text }))} selected={letterOf(item, item.selectedIndex)}
            onSelect={() => {}} testIdPrefix={`chat-quiz-record-${item.index}-option`} labelledBy={`${ids}-q`} answered
            outcome={v ? (v.isCorrect ? "correct" : "wrong") : null} correct={v && !v.isCorrect ? letterOf(item, v.correctIndex) || null : null} />
        )}
        {!written && verdict}
      </section>
      {written && <p className={cn(USER_BUBBLE, "m-0")} data-testid="chat-quiz-written">{written}</p>}
      {written && verdict && <div className={TUTOR_ROW}><TutorMark />{verdict}</div>}
    </>
  );
}

/** The open question: answered on the turn (options, a kit) or in the composer (written). */
function QuestionTurn({ quiz, item, mode, concept, count }: {
  quiz: QuizSessionHandle; item: QuizItem; mode: ChatQuizMode; concept: string; count: string;
}) {
  const { session, actions, pending } = quiz;
  const ids = useId();
  const stemId = `${ids}-q`;
  const turnRef = useRef<HTMLElement>(null);
  const typed = typedInComposer(item);
  const busy = pending || session.phase !== "active";
  const view = itemView(item);
  const mc = view.format === "multiple_choice" && !typed;
  useLayoutEffect(() => {
    if (!typed && !modalOpen()) focusAnswerStart(turnRef.current);
  }, [item.index, typed]);
  useClaimComposer(typed ? {
    placeholder: CHAT_QUIZ_COPY.placeholder, off: busy, describedBy: stemId, label: "Your answer",
    send: (text) => { actions.write?.(text); actions.submitAnswer(); },
    draft: (text) => actions.write?.(text),
  } : null);
  const primary = { ...primaryButton({ phase: session.phase, showVerdict: false, allAnswered: false, busy, hasAnswer: view.hasAnswer }), activate: () => actions.submitAnswer() };
  return (
    <section ref={turnRef} aria-labelledby={`${ids}-l`} data-testid="chat-quiz-question" data-index={item.index}
      data-format={view.format} className={cn(TUTOR_ROW, "w-full")}>
      <TutorMark />
      <QuizLabel id={`${ids}-l`} mode={mode} concept={concept} count={count} />
      <p id={stemId} className={cn(BUBBLE, "m-0 whitespace-pre-wrap")}>{item.question.question}</p>
      {mc ? (
        <OptionList options={view.options.map((o) => ({ letter: o.label, text: o.text }))} selected={letterOf(item, view.selectedIndex)}
          onSelect={(letter) => actions.select(view.options.findIndex((o) => o.label === letter))}
          testIdPrefix="chat-quiz-option" labelledBy={stemId} disabled={busy} />
      ) : !typed && (
        <div className="quiz-root quiz-embedded" data-answer-start="" tabIndex={-1}>
          <AnswerFieldFor view={view} shown={null} selectable={!busy} actions={actions} primary={primary} compact />
        </div>
      )}
      {!typed && (
        <QuestionActions
          leading={<ConfidenceControl testIdPrefix="chat-quiz-confidence" value={item.confidence ?? null}
            onChange={(level) => actions.setConfidence?.(level)} disabled={busy} />}
          submit={{ label: SUBMIT_ANSWER, busyLabel: CHECKING, busy: pending, disabled: busy || !view.hasAnswer,
            onClick: () => actions.submitAnswer(), testId: "chat-quiz-submit" }}
        />
      )}
    </section>
  );
}

/** The summary turn: the score, and the way to the quiz in Quiz. */
export function QuizSummary({ lines, reviewHref, children }: { lines: string[]; reviewHref: string | null; children?: React.ReactNode }) {
  return (
    <div className={TUTOR_ROW} data-testid="chat-quiz-summary">
      {lines.map((l, i) => <p key={i} className={cn(BUBBLE, "m-0", i > 0 && "text-sm text-text-dim")}>{l}</p>)}
      <div className={TURN_ACTIONS_ROW}>
        {reviewHref && (
          <SectionAction href={reviewHref} testId="chat-quiz-review" label={CHAT_QUIZ_COPY.review} />
        )}
        {children}
      </div>
    </div>
  );
}

export type ChatQuizProps = {
  userId: string;
  mode: ChatQuizMode;
  /** The concepts, in order (one quiz each), and their names. */
  concepts: readonly string[];
  names: ReadonlyMap<string, string>;
  courseId: string | null;
  /** Questions per concept. */
  perConcept: number;
  /** Where Quiz comes back to. */
  back: string;
  /** An unfinished quiz to go on with (a practice set's, after a reload). */
  resumeId?: string | null;
  /** Told the attempt of each quiz as it is written. */
  onAttempt?: (attemptId: string) => void;
  /** The whole run is done. */
  onFinished?: (runs: ChatQuizRun[]) => void;
  /** More under the summary (the exam's way on to the plan). */
  after?: React.ReactNode;
};

function startOf(session: QuizSession, mode: ChatQuizMode, conceptId: string, courseId: string | null, count: number) {
  return [{ intent: "practice" as const, scope: { kind: "concept" as const, conceptId }, conceptId, courseId },
    { ...session.config, count, feedback: mode === "exam" ? "at-end" as const : "as-you-go" as const, sessionMode: "practice" as const }] as const;
}

/** The run: one quiz per concept, one after another, then the summary. */
export function ChatQuiz({ userId, mode, concepts, names, courseId, perConcept, back, resumeId = null, onAttempt, onFinished, after }: ChatQuizProps) {
  const entry = useMemo<EntryRequest>(() => ({ ...(resumeId ? { attempt: resumeId } : {}), source: { kind: "link", returnTo: back } }), [resumeId, back]);
  const quiz = useQuizSession(userId, entry, { embedded: true, explicitConcept: true });
  const { session, actions } = quiz;
  const [runs, setRuns] = useState<ChatQuizRun[]>([]);
  const filed = useRef(new Set<string>());
  const started = useRef(false);
  const nameOf = (id: string) => names.get(id) ?? "";
  const done = runs.length > 0 && runs.length >= (resumeId ? 1 : concepts.length);
  useRunOpen(!done);

  // A fresh run writes its first quiz at once (the student asked for it).
  useEffect(() => {
    if (resumeId || started.current || session.phase !== "home" || concepts.length === 0) return;
    started.current = true;
    actions.start(...startOf(session, mode, concepts[0], courseId, perConcept));
  }, [resumeId, session, mode, concepts, courseId, perConcept, actions]);
  useEffect(() => { if (session.attemptId) onAttempt?.(session.attemptId); }, [session.attemptId]); // eslint-disable-line react-hooks/exhaustive-deps
  // A verdict shown, the next question follows as the next turn.
  useEffect(() => { if (session.phase === "answered") actions.next(); }, [session.phase, actions]);
  // A quiz scored: kept as a run, and the next concept's written.
  useEffect(() => {
    const id = session.attemptId;
    if (session.phase !== "results" || !session.result || !id || filed.current.has(id)) return;
    filed.current.add(id);
    const run = { conceptId: session.conceptId, name: nameOf(session.conceptId), attemptId: id, items: session.items, result: session.result };
    const all = [...runs, run];
    setRuns(all);
    const next = concepts[all.length];
    if (!resumeId && next) actions.start(...startOf(session, mode, next, courseId, perConcept));
    else onFinished?.(all);
  }, [session.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  const filedNow = session.attemptId !== null && filed.current.has(session.attemptId);
  // "2 of 5": the questions written so far, and the ones still to write
  const current = filedNow ? 0 : session.items.length;
  const toWrite = resumeId ? 0 : Math.max(0, concepts.length - runs.length - (current > 0 ? 1 : 0)) * perConcept;
  const total = runs.reduce((s, r) => s + r.items.length, 0) + current + toWrite;
  let n = 0;
  const countOf = () => CHAT_QUIZ_COPY.count(++n, Math.max(total, n));
  const records = (items: QuizItem[], conceptId: string) => items.filter((i) => i.verdict).map((i) => (
    <QuestionRecord key={`${conceptId}:${i.index}`} item={i} mode={mode} concept={nameOf(conceptId)} count={countOf()}
      showVerdict={mode === "practice" || done} />
  ));
  const live = !filedNow && session.phase === "active" ? session.items[session.cursor] : undefined;
  const writing = session.phase === "generating";
  return (
    <div className="flex w-full flex-col gap-4" data-testid="chat-quiz" data-mode={mode} data-phase={done ? "done" : session.phase}>
      {runs.map((r) => <React.Fragment key={r.attemptId}>{records(r.items, r.conceptId)}</React.Fragment>)}
      {!filedNow && records(session.items, session.conceptId)}
      {live && <QuestionTurn key={`${session.attemptId}:${live.index}`} quiz={quiz} item={live} mode={mode} concept={nameOf(session.conceptId)} count={countOf()} />}
      {writing && <QuizStatus testId="chat-quiz-writing" text={mode === "exam" ? CHAT_QUIZ_COPY.writingExam : CHAT_QUIZ_COPY.writing(nameOf(session.conceptId))} />}
      {session.phase === "submitting" && <QuizStatus testId="chat-quiz-scoring" text={CHECKING} />}
      {session.phase === "error" && (
        <div role="alert" data-testid="chat-quiz-error" className="flex items-center gap-3 font-sans text-sm text-text-muted">
          <span>{session.error?.message ?? CHAT_QUIZ_COPY.failed}</span>
          {session.error?.retryable !== false && (
            <SectionAction testId="chat-quiz-retry" onClick={() => actions.retry()} label={CHAT_QUIZ_COPY.retry} />
          )}
        </div>
      )}
      {done && (
        <QuizSummary lines={summaryLines(mode, runs)}
          reviewHref={buildQuizHref({ concept: runs[0].conceptId }, { kind: "link", returnTo: back })}>{after}</QuizSummary>
      )}
    </div>
  );
}
