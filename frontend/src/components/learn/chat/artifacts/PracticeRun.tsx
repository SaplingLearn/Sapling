"use client";
// Practice in the artifacts pane: a REAL quiz run, not a lookalike. It is the
// quiz's own session (useQuizSession, embedded) and screens (QuizQuestion,
// QuizResults) on the session plan's concepts, one attempt per concept in
// turn, each generated, answered and submitted through the quiz API: saved to
// Quiz like any attempt, so its history and the repetition guard see it, and
// mastery moves as it does on /quiz. Under it, the earlier attempts on those
// concepts, as a history: each score drawn, its date, and whether it went up
// from the last try on that concept.
//
// Laid out by the PANE's width (`@container`), from a 360px column to full
// screen; the run's own screens do the same through `quiz/embedded.css`.
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useUser } from "@/context/UserContext";
import { getCourses, getGraph, type EnrolledCourse } from "@/lib/api";
import { cn } from "@/lib/cn";
import { plural } from "@/lib/plural";
import { nextConceptInQueue } from "@/lib/quiz/proposals";
import { buildQuizHref, type EntryRequest } from "@/lib/quiz/source";
import type { AttemptSummary, Phase, QuizSession } from "@/lib/quiz/types";
import type { GraphEdge, GraphNode } from "@/lib/types";
import { useQuizSession, type QuizSessionHandle } from "@/lib/quiz/useQuizSession";
import { usePrefersReducedMotion } from "@/lib/usePrefersReducedMotion";
import { QuizQuestion } from "@/components/quiz/question/QuizQuestion";
import { QuizResults } from "@/components/quiz/results/QuizResults";
import { QuizErrorPanel } from "@/components/quiz/QuizErrorPanel";
import { conceptSiblings, conceptSummaryOf } from "@/components/quiz/conceptSummary";
import "@/components/quiz/quiz.css";
import "@/components/quiz/embedded.css";
import type { Artifact } from "./model";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

export const PRACTICE_COPY = {
  title: "Practice today's plan",
  titleNoPlan: "How your quizzes have gone",
  lede: "A real quiz, saved to Quiz like any other, and your skill moves with it.",
  ledeNoPlan: "Every quiz on this course, newest first. Practice starts from a session's plan.",
  planLabel: (n: number) => `Today's plan · ${plural(n, "concept")}`,
  /** A set the student asked for in a chat: the pane's head names it, so the label says what it is. */
  setLabel: (n: number) => `Practice set · ${plural(n, "concept")}`,
  // How many questions come is known only once they are written (a concept's
  // bank can be short), so the count is never promised before then.
  setup: (difficulty: string, concepts: number) =>
    concepts > 1 ? `A few questions on each, one after another · ${difficulty}` : `A few questions · ${difficulty}`,
  writing: "Writing your quiz",
  writingDetail: (concept: string, difficulty: string) =>
    `A few questions${concept ? ` on ${concept}` : ""}${difficulty ? ` · ${difficulty.toLowerCase()}` : ""}`,
  writingSlow: "Still writing. Longer quizzes take a little more time.",
  cancel: "Cancel",
  short: (n: number) => `Only ${plural(n, "question")} ${n === 1 ? "was" : "were"} ready for this concept.`,
  start: "Start practice",
  earlier: "Earlier attempts",
  score: (right: number, asked: number) => `${right} of ${asked} right`,
  last: (right: number, asked: number) => `last ${right}/${asked}`,
  unfinished: "Not finished",
  finish: "Finish in Quiz",
  open: "Open in Quiz",
  average: (pct: number, n: number) => `${pct}% right across ${plural(n, "finished quiz", "finished quizzes")}.`,
  trendUp: (now: number, before: number) => ` Your latest ones average ${now}%, up from ${before}%.`,
  trendDown: (now: number, before: number) => ` Your latest ones average ${now}%, down from ${before}%.`,
  up: (from: string) => `Up from ${from}`,
  down: (from: string) => `Down from ${from}`,
  same: "Same as last time",
  justNow: "Just now",
  chart: "Each quiz, oldest to newest",
};

/** The phases the question screen owns (QuizScreen's QUESTION_PHASES). */
const QUESTION_PHASES = new Set(["generating", "active", "answered", "confirm-leave", "submitting"]);

type Graph = { nodes: GraphNode[]; edges: GraphEdge[]; courses: EnrolledCourse[] };
const NO_GRAPH: Graph = { nodes: [], edges: [], courses: [] };

/** The student's graph and courses, read as the quiz route reads them: what
 *  names, colours and places each concept. A failed read leaves the run
 *  working, with the concepts unnamed. */
function useQuizGraph(userId: string): Graph {
  const [graph, setGraph] = useState<Graph>(NO_GRAPH);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    Promise.all([getGraph(userId), getCourses(userId)]).then(([g, c]) => {
      if (live) setGraph({ nodes: (g.nodes ?? []) as GraphNode[], edges: (g.edges ?? []) as GraphEdge[], courses: c.courses ?? [] });
    }, () => {});
    return () => { live = false; };
  }, [userId]);
  return graph;
}

// ── Scores ──────────────────────────────────────────────────────────────

// A score is drawn as itself, in one colour: the quiz has no pass mark, so
// nothing here grades a score as good or bad (owner, 2026-12-06).

/** The share right, or null for an attempt with no score yet. */
const ratioOf = (t: AttemptSummary): number | null => (t.score != null && t.total ? t.score / t.total : null);
const SCORE_FILL = "var(--accent)";
const fraction = (t: AttemptSummary) => `${t.score}/${t.total}`;
const pctOf = (r: number) => Math.round(r * 100);
const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;
const scoreText = (t: AttemptSummary) => PRACTICE_COPY.score(t.score as number, t.total as number);

/** "Today", "Yesterday", or "Nov 30". */
export function dayOf(iso: string | null, now = new Date()): string {
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return "";
  const start = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((start(now) - start(d)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** How a try compares with the last scored one on its concept (the list is
 *  newest first). Null for an unfinished try, and for one with no earlier try
 *  in the list (the list is the latest few, so "first try" could be untrue). */
export function trendOf(attempts: AttemptSummary[], k: number): { dir: "up" | "down" | "same"; text: string } | null {
  const t = attempts[k];
  const r = ratioOf(t);
  if (r === null) return null;
  const prev = attempts.slice(k + 1).find((p) => p.concept_node_id === t.concept_node_id && ratioOf(p) !== null);
  if (!prev) return null;
  const p = ratioOf(prev) as number;
  if (Math.abs(r - p) < 0.005) return { dir: "same", text: PRACTICE_COPY.same };
  return r > p ? { dir: "up", text: PRACTICE_COPY.up(fraction(prev)) } : { dir: "down", text: PRACTICE_COPY.down(fraction(prev)) };
}

/** The headline: the average, and where the newer half sits against the older. */
export function summaryLine(attempts: AttemptSummary[]): string {
  const rs = attempts.map(ratioOf).filter((r): r is number => r !== null);
  if (rs.length === 0) return "";
  let line = PRACTICE_COPY.average(pctOf(mean(rs)), rs.length);
  if (rs.length >= 3) {
    const half = Math.ceil(rs.length / 2);
    const now = pctOf(mean(rs.slice(0, half)));
    const before = pctOf(mean(rs.slice(half)));
    if (now > before) line += PRACTICE_COPY.trendUp(now, before);
    else if (now < before) line += PRACTICE_COPY.trendDown(now, before);
  }
  return line;
}

const RING_R = 17;
const RING_C = 2 * Math.PI * RING_R;

/** A score as a ring: the arc is the share right. The row says the score in
 *  words, so the ring is decoration to a screen reader. */
function ScoreRing({ t }: { t: AttemptSummary }) {
  const r = ratioOf(t);
  return (
    <span className="relative grid size-11 flex-none place-items-center" aria-hidden="true">
      <svg viewBox="0 0 44 44" className="absolute inset-0 size-full -rotate-90">
        <circle cx="22" cy="22" r={RING_R} fill="none" stroke="var(--border)" strokeWidth="4" strokeDasharray={r === null ? "3 4" : undefined} />
        {r !== null && r > 0 && (
          <circle cx="22" cy="22" r={RING_R} fill="none" stroke={SCORE_FILL} strokeWidth="4" strokeLinecap="round"
            strokeDasharray={`${Math.max(r * RING_C - 4, 0.5)} ${RING_C}`} />
        )}
      </svg>
      <span className="relative text-xs font-semibold tabular-nums text-text">{r === null ? "–" : fraction(t)}</span>
    </span>
  );
}

const ARROW = { up: "↑ ", down: "↓ ", same: "= " } as const;
const TREND_INK = { up: "text-brand-forest", down: "text-err", same: "text-text-dim" } as const;

/** `finish`: an unfinished attempt's link into Quiz (null while Quiz is hidden). */
type Finish = ((quizId: string) => string) | null;

function AttemptRow({ attempts, k, finish }: { attempts: AttemptSummary[]; k: number; finish: Finish }) {
  const t = attempts[k];
  const trend = trendOf(attempts, k);
  const r = ratioOf(t);
  const when = t.quiz_id.startsWith("just:") ? PRACTICE_COPY.justNow : dayOf(t.created_at);
  const resumable = r === null && finish !== null && t.status === "in_progress";
  return (
    <li className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 gap-y-1 border-b border-border py-3.5 last:border-b-0 @md:grid-cols-[auto_minmax(0,1fr)_auto]"
      data-testid="artifact-practice-attempt">
      <ScoreRing t={t} />
      <div className="flex min-w-0 flex-col gap-0.5">
        <strong className="truncate text-base font-semibold text-text">{t.concept_name}</strong>
        <span className="text-sm text-text-dim">
          {r === null ? PRACTICE_COPY.unfinished : scoreText(t)}
          {when && <span className="text-text-muted"> · {when}</span>}
          {t.difficulty && <span className="text-text-muted"> · {t.difficulty}</span>}
        </span>
      </div>
      {(trend || resumable) && (
        <div className="col-start-2 text-sm @md:col-start-3 @md:text-right">
          {trend && <span className={cn("font-medium", TREND_INK[trend.dir])}><span aria-hidden="true">{ARROW[trend.dir]}</span>{trend.text}</span>}
          {resumable && (
            <a className="font-medium text-brand-forest underline underline-offset-2 hover:text-brand-forest-hover" data-testid="artifact-practice-finish"
              href={finish?.(t.quiz_id)}>{PRACTICE_COPY.finish}</a>
          )}
        </div>
      )}
    </li>
  );
}

/** Each finished quiz as a bar, its height the share right, oldest to newest.
 *  Each bar names its quiz; the list beside it is the same data as text. */
function ScoreBars({ scored }: { scored: AttemptSummary[] }) {
  const oldestFirst = scored.slice().reverse();
  return (
    <figure className="m-0 flex flex-col gap-3 rounded-lg bg-bg-subtle p-4" data-testid="artifact-practice-chart">
      <figcaption className="text-sm font-medium text-text-dim">{PRACTICE_COPY.chart}</figcaption>
      <div className="flex h-20 items-end gap-0.5 border-b border-border-strong">
        {oldestFirst.map((t) => {
          const r = ratioOf(t) as number;
          const label = `${t.concept_name}, ${dayOf(t.created_at)}: ${scoreText(t)}`;
          return (
            <span key={t.quiz_id} role="img" title={label} aria-label={label} className="max-w-10 flex-1 rounded-t-xs"
              style={{ height: `${Math.max(pctOf(r), 4)}%`, background: SCORE_FILL }} />
          );
        })}
      </div>
    </figure>
  );
}

/** The attempts already made on these concepts, newest first. */
function EarlierAttempts({ attempts, finish }: { attempts: AttemptSummary[]; finish: Finish }) {
  const line = summaryLine(attempts);
  const scored = attempts.filter((t) => ratioOf(t) !== null);
  return (
    <section className="flex flex-col gap-4" aria-labelledby="artifact-practice-earlier-h" data-testid="artifact-practice-earlier">
      <div className="flex flex-col gap-1.5">
        <h3 id="artifact-practice-earlier-h" className="h-serif m-0 text-xl text-text">{PRACTICE_COPY.earlier}</h3>
        {line && <p className="m-0 text-md text-text-dim" data-testid="artifact-practice-summary">{line}</p>}
      </div>
      <div className="flex flex-col gap-4 @2xl:grid @2xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @2xl:items-start @2xl:gap-8">
        {scored.length >= 3 && <ScoreBars scored={scored} />}
        <ol className="m-0 flex list-none flex-col p-0">
          {attempts.map((t, k) => <AttemptRow key={t.quiz_id} attempts={attempts} k={k} finish={finish} />)}
        </ol>
      </div>
    </section>
  );
}

// ── The run ─────────────────────────────────────────────────────────────

function StartPanel({ conceptIds, graph, quiz, attempts, byRequest }: {
  conceptIds: string[]; graph: Graph; quiz: QuizSessionHandle; attempts: AttemptSummary[]; byRequest: boolean;
}) {
  const { session, actions } = quiz;
  const first = graph.nodes.find((n) => n.id === conceptIds[0]) ?? null;
  const start = () => actions.start({
    intent: "practice", scope: { kind: "due", queue: conceptIds }, conceptId: conceptIds[0], courseId: first?.course_id ?? null,
  });
  const concepts = conceptIds.map((id) => ({
    id, name: graph.nodes.find((n) => n.id === id)?.concept_name ?? null,
    last: attempts.find((t) => t.concept_node_id === id && ratioOf(t) !== null) ?? null,
  }));
  return (
    <section className="flex flex-col gap-4 rounded-lg border border-border bg-bg-panel p-5 @md:p-6"
      aria-labelledby="artifact-practice-setup-h" data-testid="artifact-practice-setup">
      <h3 id="artifact-practice-setup-h" className="label-micro m-0 inline-flex items-center gap-2">
        <span className="size-2 rounded-full bg-c-amber" aria-hidden="true" />
        {byRequest ? PRACTICE_COPY.setLabel(conceptIds.length) : PRACTICE_COPY.planLabel(conceptIds.length)}
      </h3>
      {concepts.some((c) => c.name) && (
        <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
          {concepts.map((c) => c.name && (
            <li key={c.id} className="inline-flex items-center gap-2 rounded-full border border-border bg-bg-subtle px-3 py-1 text-sm text-text">
              <span className="font-medium">{c.name}</span>
              {c.last && <span className="tabular-nums text-text-muted">{PRACTICE_COPY.last(c.last.score as number, c.last.total as number)}</span>}
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t border-border pt-4">
        <button type="button" className="btn btn--primary" onClick={start} data-testid="artifact-practice-start">{PRACTICE_COPY.start}</button>
        <span className="text-md text-text-muted">{PRACTICE_COPY.setup(session.config.difficulty, conceptIds.length)}</span>
      </div>
    </section>
  );
}

/** While the questions are written: what is coming, without a count the
 *  concept's bank may not have (the quiz says "Question 1 of 4" once they are
 *  here), and a way off. */
function Writing({ concept, difficulty, onCancel }: { concept: string; difficulty: string; onCancel: () => void }) {
  return (
    <div className="quiz-question" data-testid="quiz-generating">
      <div className="quiz-question__col">
        <div className="quiz-generating" role="status">
          <p className="quiz-generating__title h-serif">{PRACTICE_COPY.writing}</p>
          <p className="quiz-generating__detail" data-testid="artifact-practice-writing">{PRACTICE_COPY.writingDetail(concept, difficulty)}</p>
          <div className="quiz-generating__bar" aria-hidden="true"><span className="quiz-generating__fill" /></div>
          <p className="quiz-generating__slow">{PRACTICE_COPY.writingSlow}</p>
        </div>
        <div>
          <button type="button" className="btn btn--sm" onClick={onCancel} data-testid="quiz-cancel-generate">{PRACTICE_COPY.cancel}</button>
        </div>
      </div>
    </div>
  );
}

/** A finished run as a history row, so the list has it before it is re-read. */
function finishedOf(session: QuizSession, conceptName: string): AttemptSummary | null {
  const r = session.result;
  if (!r || !session.attemptId) return null;
  const now = new Date().toISOString();
  return {
    quiz_id: `just:${session.attemptId}`, status: "completed", concept_node_id: session.conceptId, concept_name: conceptName,
    course_id: session.courseId, score: r.score, total: r.total, difficulty: session.config.difficulty,
    mastery_before: r.mastery_before, mastery_after: r.mastery_after, p_delta: r.mastery_after - r.mastery_before,
    created_at: now, completed_at: now,
  };
}

/** The run: the start panel, then the quiz's own question and results screens. */
function PracticeRun({ conceptIds, attempts, byRequest, onPhase, onFinished }: {
  conceptIds: string[]; attempts: AttemptSummary[]; byRequest: boolean; onPhase: (p: Phase) => void; onFinished: (t: AttemptSummary) => void;
}) {
  const { userId } = useUser();
  // One entry for the run's life: the queue is the plan's concepts.
  const key = conceptIds.join(",");
  const entry = useMemo<EntryRequest>(() => ({ scope: "due", queue: key.split(","), source: { kind: "link", returnTo: "/learn" } }), [key]);
  const quiz = useQuizSession(userId ?? "", entry, { embedded: true, explicitConcept: byRequest });
  const graph = useQuizGraph(userId ?? "");
  const reduced = usePrefersReducedMotion();
  const { session, pending, config, actions } = quiz;
  const node = graph.nodes.find((n) => n.id === session.conceptId) ?? null;
  const concept = useMemo(() => conceptSummaryOf(node, graph.courses, session.conceptId), [node, graph.courses, session.conceptId]);
  useEffect(() => { onPhase(session.phase); }, [session.phase, onPhase]);
  const finished = session.phase === "results" ? finishedOf(session, concept.name) : null;
  useEffect(() => { if (finished) onFinished(finished); }, [finished?.quiz_id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A short quiz is said in the pane, not in a toast over its head (and not
  // at all for a set the student asked for: its count is the run's own).
  const quiet = useMemo(() => ({ ...session, deliveredShort: false }), [session]);
  const short = !byRequest && session.deliveredShort && session.items.length > 0 && QUESTION_PHASES.has(session.phase);

  const body = () => {
    if (!userId) return null;
    if (session.phase === "error" && session.error) return <QuizErrorPanel error={session.error} actions={actions} />;
    if (session.phase === "generating") return <Writing concept={concept.name} difficulty={session.config.difficulty} onCancel={() => actions.cancel()} />;
    if (QUESTION_PHASES.has(session.phase)) {
      return <QuizQuestion session={quiet} actions={actions} config={config} concept={concept} userId={userId}
        courseId={node?.course_id ?? null} pending={pending} embedded />;
    }
    if (session.phase === "results") {
      return <QuizResults session={session} actions={actions} concept={concept} embedded prefersReducedMotion={reduced}
        neighbourhood={{ siblings: conceptSiblings(node, graph.nodes, graph.courses, graph.edges) }}
        nextConcept={nextConceptInQueue(session, graph.nodes)} />;
    }
    return <StartPanel conceptIds={conceptIds} graph={graph} quiz={quiz} attempts={attempts} byRequest={byRequest} />;
  };
  return (
    <div className="quiz-root quiz-embedded" data-testid="artifact-practice-run" data-phase={session.phase}
      style={concept.color ? ({ "--quiz-accent": concept.color } as React.CSSProperties) : undefined}>
      {short && <p role="status" className="m-0 mb-3 text-sm text-text-muted" data-testid="artifact-practice-short">{PRACTICE_COPY.short(session.items.length)}</p>}
      {body()}
    </div>
  );
}

/** A run on the plan's concepts where Quiz is shown and there is a plan;
 *  the earlier attempts; and the one link out to Quiz. While a run is under
 *  way it has the pane to itself. */
/** A set the student asked for in a chat (a `practice` reference row), not the plan's. */
export const byRequestOf = (a: Of<"practice">): boolean => a.id.startsWith("made:");

/** `back`: where Quiz comes back to (this session, the course page, the Tutor home). */
export function PracticeView({ a, quizHref, back = null }: { a: Of<"practice">; quizHref: string | null; back?: string | null }) {
  const finish: Finish = quizHref === null ? null : (quizId) => buildQuizHref({ attempt: quizId }, { kind: "link", returnTo: back ?? "/learn" });
  const canRun = quizHref !== null && a.conceptIds.length > 0;
  const byRequest = byRequestOf(a);
  const [phase, setPhase] = useState<Phase>("home");
  const [done, setDone] = useState<AttemptSummary[]>([]);
  const onFinished = useCallback((t: AttemptSummary) => setDone((d) => (d.some((x) => x.quiz_id === t.quiz_id) ? d : [t, ...d])), []);
  const attempts = useMemo(() => [...done, ...a.attempts], [done, a.attempts]);
  const resting = !canRun || phase === "home";
  return (
    <div className="@container flex flex-col gap-8 font-sans" data-testid="artifact-practice">
      {resting && (
        <header className="flex flex-col items-start gap-4 @sm:flex-row @sm:justify-between">
          <div className="flex min-w-0 flex-col gap-2">
            {/* a set asked for in a chat is headed by the pane ("Practice: Two's Complement") */}
            {!(canRun && byRequest) && <h2 className="h-serif m-0 text-2xl text-text @md:text-3xl">{canRun ? PRACTICE_COPY.title : PRACTICE_COPY.titleNoPlan}</h2>}
            <p className="body-serif m-0 text-base text-text-dim italic">{canRun ? PRACTICE_COPY.lede : PRACTICE_COPY.ledeNoPlan}</p>
          </div>
          {quizHref && <a className="btn btn--sm flex-none" href={quizHref} data-testid="artifact-practice-open">{PRACTICE_COPY.open}</a>}
        </header>
      )}
      {canRun && <PracticeRun conceptIds={a.conceptIds} attempts={attempts} byRequest={byRequest} onPhase={setPhase} onFinished={onFinished} />}
      {resting && attempts.length > 0 && <EarlierAttempts attempts={attempts} finish={finish} />}
    </div>
  );
}
