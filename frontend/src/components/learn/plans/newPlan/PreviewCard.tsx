"use client";
// "Your plan" (board 9's right column): what the choices make, updated in
// place as they change, and the one place that says it. A pale sap header (the
// title, three counts), where the student starts (the squares alone: each
// names its concept and level), the sessions with their days, and the two
// create buttons. Beside the form it stays in view as the page scrolls, no
// taller than the window: the middle scrolls, the buttons stay at its foot.
// No gradient: a plain card with a flat tint.
import React from "react";
import { motion } from "framer-motion";
import { Skeleton } from "@/components/Skeleton";
import { AnimatedNumber } from "@/components/screens/AnimatedNumber";
import { levelFor } from "@/lib/levels";
import { plural } from "@/lib/plural";
import { useMotionPresets } from "@/lib/motion";
import type { Plan, PlanPreview, PlanTarget } from "@/lib/plans/types";
import { ReadinessKey } from "../parts/ReadinessKey";
import { SECTION_LABEL } from "../../tutor/sectionLabel";
import { PreviewSessions } from "./PreviewSessions";
import type { CreateError } from "./useCreatePlan";

import { Button } from "@/components/ui";

/** A figure under the title; null until it is known (no guess in its place). */
function Stat({ label, value, of, testId }: { label: string; value: number; of?: number; testId: string }) {
  return (
    <div className="min-w-0 pr-3.5 last:pr-0 [&+&]:border-l [&+&]:border-[color-mix(in_srgb,var(--sap-900)_12%,transparent)] [&+&]:pl-3.5">
      <dt className="text-xs font-semibold text-text-muted">{label}</dt>
      <dd className="m-0 mt-0.5 text-xl font-bold whitespace-nowrap text-text tabular-nums">
        <AnimatedNumber value={value} data-testid={testId} />
        {of != null && <span className="text-sm font-semibold text-text-muted" data-testid={`${testId}-of`}> / {of}</span>}
      </dd>
    </div>
  );
}

function CreateFailed({ error, code, onOpenPlan }: { error: CreateError; code: string; onOpenPlan: (plan: Plan) => void }) {
  const open = (plan: Plan, label: string) => (
    <Button variant="link" className="p-0 text-sm" onClick={() => onOpenPlan(plan)} data-testid="new-plan-open-active">{label}</Button>
  );
  return (
    <p role="alert" data-testid="new-plan-create-error" className="m-0 text-center text-sm text-err">
      {error.kind === "active" && <>{code || "This course"} already has a plan in progress. {error.plan && open(error.plan, "Open it")}</>}
      {error.kind === "start" && <>Your plan is made, but session 1 couldn&apos;t start. {open(error.plan, "Open the plan")}</>}
      {error.kind === "failed" && "Couldn’t make the plan. Try again."}
      {error.kind === "open" && <>Couldn&apos;t start that plan&apos;s session. {open(error.plan, "Try again")}</>}
    </p>
  );
}

export type PreviewCardProps = {
  target: PlanTarget;
  preview: { data: PlanPreview | null; loading: boolean; failed: boolean };
  /** The picked concepts, before a preview adds what they build on. */
  picked: readonly string[];
  /** The most concepts this plan may pick (the backend's bound, off the options). */
  max: number;
  count: number;
  /** A concept's belief today (null: not started), for a card with no preview yet. */
  beliefOf: (id: string) => number | null;
  /** A concept's name; "" for one the graph does not have. */
  nameOf: (id: string) => string;
  today: Date;
  code: string;
  busy: boolean;
  error: CreateError | null;
  onCreate: (start: boolean) => void;
  onOpenPlan: (plan: Plan) => void;
};

export function PreviewCard(p: PreviewCardProps) {
  const m = useMotionPresets();
  const data = p.preview.data;
  const belief = (id: string) => (data ? data.readiness_start[id] ?? null : p.beliefOf(id));
  // A concept the graph has no name for is left out, never shown by its id.
  const ids = (data?.concept_ids ?? p.picked).filter((id) => p.nameOf(id));
  const concepts = ids.map((id) => ({ id, name: p.nameOf(id), level: levelFor(belief(id)), score: belief(id) }));
  const ready = concepts.filter((c) => c.level === "profic").length;
  const over = p.picked.length > p.max;
  const canCreate = !p.busy && p.picked.length > 0 && !over;
  return (
    <motion.aside variants={m.list.item} aria-label="Your plan" data-testid="new-plan-preview"
      className="card flex flex-col overflow-hidden p-0 @5xl:sticky @5xl:top-16 @5xl:max-h-[calc(100dvh-var(--sp-32)*2)]">
      <div className="shrink-0 border-b border-border bg-sap-50 px-5.5 pt-5 pb-4">
        <span className={SECTION_LABEL}>Your plan</span>
        <h2 data-testid="new-plan-preview-title" className="h-serif m-0 mt-1.5 text-3xl leading-[1.15] text-text">{p.target.title}</h2>
        <dl className="m-0 mt-3.5 flex p-0">
          <Stat label="Concepts" value={ids.length} of={p.max} testId="new-plan-stat-concepts" />
          <Stat label="Sessions" value={p.count} testId="new-plan-stat-sessions" />
        </dl>
        {p.preview.failed && <p role="status" data-testid="new-plan-preview-failed" className="m-0 mt-3 text-sm text-text-muted">Couldn&apos;t update the preview</p>}
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto pb-2">
        {ids.length > 0 && (
          <section aria-label="Where you start" className="flex flex-col gap-2.5 px-5.5 pt-4">
            <span className="label-micro" data-testid="new-plan-ready">
              Where you start · <AnimatedNumber value={ready} /> of <AnimatedNumber value={ids.length} /> ready
            </span>
            <ReadinessKey concepts={concepts} legend={false} testId="new-plan-readiness" />
          </section>
        )}
        {p.picked.length > 0 && !over && (
          <section aria-label="Sessions" className="flex flex-col gap-2.5 px-5.5 pt-4">
            <span className="label-micro">Sessions</span>
            {data ? <PreviewSessions sessions={data.sessions} target={p.target} readiness={data.readiness_start} nameOf={p.nameOf} today={p.today} />
              : p.preview.failed ? null
              : <div data-testid="new-plan-preview-loading" className="flex flex-col gap-2">{[0, 1, 2].map((i) => <Skeleton key={i} height={40} radius="var(--r-md)" />)}</div>}
          </section>
        )}
      </div>
      <div className="flex shrink-0 flex-col gap-2 border-t border-border px-5.5 pt-4 pb-5">
        {p.error && <CreateFailed error={p.error} code={p.code} onOpenPlan={p.onOpenPlan} />}
        {p.picked.length === 0 && <p role="status" data-testid="new-plan-pick-one" className="m-0 text-center text-sm text-text-muted">Pick at least one concept</p>}
        {over && (
          <p role="status" data-testid="new-plan-pick-fewer" className="m-0 text-center text-sm text-text-muted">
            A plan holds up to {p.max} concepts. Drop {plural(p.picked.length - p.max, "concept")} to make it.
          </p>
        )}
        <Button variant="primary" size="lg" className="justify-center" disabled={!canCreate} onClick={() => p.onCreate(true)} data-testid="new-plan-create-start">
          Create and start session 1
        </Button>
        <Button className="justify-center" disabled={!canCreate} onClick={() => p.onCreate(false)} data-testid="new-plan-create-later">
          Create, start later
        </Button>
        <p className="m-0 mt-0.5 text-center text-sm leading-normal text-text-muted">Each session adjusts to how the last one went.</p>
      </div>
    </motion.aside>
  );
}
