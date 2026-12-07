"use client";
// The course page's plan card (board 1): a plain white card. On the left, one
// row (owner, 2026-12-05: stacked it was too tall): what the plan is for, its
// sessions' length beside it, and the next session's chip at the row's end;
// then that session's concepts with their rings and levels, and Start. The
// left side is as tall as the card: the title row stays at its top, Start at
// its bottom, and any spare height falls between the concepts and Start. On the right, on the subtle
// fill, where the plan stands toward its target: how many concepts are ready,
// the readiness squares (no legend: the squares say it, and their picture's
// label names every level's count) and the sessions as a timeline. Levels
// are the course graph's (lib/levels.ts), never stored.
import React, { useState } from "react";
import { Icon } from "@/components/Icon";
import { LEVEL_WORDS } from "@/lib/levels";
import { nextSession, planConceptLevels, planReadyCount, startLabel, type ConceptLevel, type SkillById } from "@/lib/plans/usePlans";
import type { Plan, PlanSession } from "@/lib/plans/types";
import { RoadmapRing } from "@/components/study/RoadmapParts";
import { SC } from "@/components/study/studyModel";
import { LEVEL_STATUS } from "../../plans/parts/levels";
import { ReadinessKey } from "../../plans/parts/ReadinessKey";
import { SessionTimeline } from "../../plans/parts/SessionTimeline";
import { COURSE_PAGE_COPY, sessionChip, towardLabel } from "./coursePlanCopy";

import { Button } from "@/components/ui";

/** One of the session's concepts: its ring, its name, its level in the level's ink. */
function MiniConcept({ concept }: { concept: ConceptLevel }) {
  const st = LEVEL_STATUS[concept.level];
  return (
    <li className="flex min-w-0 items-center gap-2.5 rounded-md bg-bg-subtle px-2.5 py-2" data-testid={`plan-today-concept-${concept.id}`}>
      <RoadmapRing concept={{ st, m: Math.round((concept.score ?? 0) * 100) }} />
      <span className="min-w-0">
        <b className="block text-md leading-tight font-semibold text-text">{concept.name}</b>
        <small className="block text-xs leading-[1.3]" style={{ color: SC[st] }}>{LEVEL_WORDS[concept.level]}</small>
      </span>
    </li>
  );
}

/** Start (or resume) a plan session; a refusal is said under the buttons. */
function useStart(onStart: () => Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const start = async () => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await onStart();
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return { busy, failed, start: () => void start() };
}

/** The next session's chip ("Today · session 2 of 4"), at the end of the title row. */
function SessionChip({ session, total, today }: { session: PlanSession; total: number; today: Date }) {
  return (
    <span className="ml-auto inline-flex h-5.5 shrink-0 items-center gap-1.25 self-center rounded-full bg-brand-forest px-2.25 text-sm font-semibold whitespace-nowrap text-text-on-fill" data-testid="plan-today-chip">
      <Icon name="art-plan" size={12} />{sessionChip(session, total, today)}
    </span>
  );
}

function TodayPanel({ session, concepts, onStart }: {
  session: PlanSession;
  concepts: ConceptLevel[];
  onStart: () => Promise<void>;
}) {
  const { busy, failed, start } = useStart(onStart);
  return (
    // flex-1 to the card's height; Start's mt-auto takes the spare height above it
    <section aria-label="Next session" data-testid="plan-today" className="flex flex-1 flex-col gap-3.5">
      {concepts.length > 0 && (
        <ul className="m-0 grid list-none grid-cols-1 gap-2 p-0 @lg:grid-cols-3">
          {concepts.map((c) => <MiniConcept key={c.id} concept={c} />)}
        </ul>
      )}
      <Button variant="primary" size="lg" className="mt-auto self-start" onClick={start} aria-disabled={busy} data-testid="plan-start">
        {startLabel(session)}<Icon name="chev" size={14} />
      </Button>
      {failed && <p role="alert" className="m-0 text-sm text-err" data-testid="plan-start-error">{COURSE_PAGE_COPY.startFailed(session.index)}</p>}
    </section>
  );
}

export function PlanCard({ plan, skillById, nameOf, today = new Date(), onStartSession }: {
  plan: Plan;
  skillById: SkillById;
  nameOf: (conceptId: string) => string;
  today?: Date;
  onStartSession: (planId: string, index: number) => Promise<void>;
}) {
  const next = nextSession(plan);
  const levels = planConceptLevels(plan.concept_ids, plan, skillById, nameOf);
  // a concept the course's graph cannot name is left out, never given a stand-in name
  const nextLevels = next ? planConceptLevels(next.kind === "practice_exam" ? [] : next.concept_ids, plan, skillById, nameOf).filter((c) => c.name) : [];
  const toward = towardLabel(plan.target);
  return (
    <article aria-label={`${plan.target.title} plan`} data-testid="plan-card" data-plan-id={plan.id} className="card @container overflow-hidden">
      <div className="grid grid-cols-1 @2xl:grid-cols-[minmax(0,1fr)_--spacing(65)]">
        <div className="flex min-w-0 flex-col gap-4.5 px-6.5 pt-5.5 pb-6">
          {/* one row: the title, then the chip */}
          <header className="flex flex-wrap items-baseline gap-x-3 gap-y-2">
            <h2 className="h-serif m-0 min-w-0 text-4xl leading-[1.15] text-text" data-testid="plan-title">{plan.target.title}</h2>
            {next && <SessionChip session={next} total={plan.sessions.length} today={today} />}
          </header>
          {next ? (
            <TodayPanel session={next} concepts={nextLevels}
              onStart={() => onStartSession(plan.id, next.index)} />
          ) : <p className="m-0 text-md text-text-dim">{COURSE_PAGE_COPY.allDone}</p>}
        </div>
        <aside aria-label={toward} data-testid="plan-toward"
          className="flex flex-col gap-3 border-border bg-bg-subtle px-5.5 pt-5.5 pb-4.5 max-@2xl:border-t @2xl:border-l">
          <div className="-mt-0.5 flex items-baseline gap-1.5" data-testid="plan-ready">
            <b className="text-3xl leading-none font-bold text-text tabular-nums">{planReadyCount(plan, skillById)} of {plan.concept_ids.length}</b>
            <span className="text-md text-text-dim">{COURSE_PAGE_COPY.conceptsReady}</span>
          </div>
          {/* The squares alone: no legend under them (they already say it); their
              picture's label names every level's count for a screen reader. */}
          <ReadinessKey concepts={levels} legend={false} />
          <SessionTimeline className="mt-1.5" sessions={plan.sessions} target={plan.target} nameOf={nameOf} today={today} />
        </aside>
      </div>
    </article>
  );
}
