import { Skeleton } from "@/components/Skeleton";
import { plural } from "@/lib/plural";

import { SpaceBar } from "../shared/SpaceBar";
import { TierLabel } from "../shared/TierMarks";
import { FIELD_LABEL, FIELD_NOTE } from "./Field";
import type { PlanState } from "./usePlan";

const NOTE = `${FIELD_NOTE} m-0 leading-normal`;

/**
 * What the guide will cover for the choices as they stand: how many sections
 * and how long it reads, how it spends its space, and each planned section
 * with its mastery tier and share. The server stores this same plan when the
 * guide is made and writes exactly these sections
 * (services/study_guides/outline.py); only their titles and main ideas are
 * left to the writer. `ready` is false while there is no class and material
 * to plan for, which is also the case while the class's materials are still
 * `loading`.
 */
export function PlannedOutline({ ready, loading, state }: { ready: boolean; loading: boolean; state: PlanState }) {
  return (
    <section
      className="flex min-w-0 flex-col gap-3.5 rounded-lg bg-bg-inset p-4.5"
      aria-label="Planned outline"
      aria-busy={state.loading}
      data-testid="guide-new-outline"
    >
      <span className={FIELD_LABEL}>Planned outline</span>
      {loading ? <p className={NOTE}>Loading this class&apos;s materials…</p> : <OutlineBody ready={ready} state={state} />}
    </section>
  );
}

function OutlineBody({ ready, state }: { ready: boolean; state: PlanState }) {
  if (!ready) return <p className={NOTE}>Pick at least one material to see the outline.</p>;
  if (state.failed) return <p className={NOTE}>Couldn&apos;t plan the outline. You can still generate the guide.</p>;
  const plan = state.plan;
  if (!plan) return <OutlineSkeleton />;
  if (plan.sections.length === 0) return <p className={NOTE}>These materials name no topics yet. The guide picks its sections as it&apos;s written.</p>;
  return (
    <div className="flex flex-col gap-3.5" data-stale={state.loading || undefined}>
      <p className="m-0 font-serif text-2xl leading-tight text-text">
        {plural(plan.sections.length, "section")} · <span data-testid="guide-new-outline-minutes">about {plan.minutes} min</span>
      </p>
      <SpaceBar bars={plan.sections} />
      <ol className="m-0 flex list-none flex-col gap-3 p-0">
        {plan.sections.map((section, i) => (
          <li key={`${i}-${section.title}`} className="flex items-start gap-2.5" data-testid={`guide-new-outline-section-${i}`} data-tier={section.tier}>
            <span
              aria-hidden="true"
              className="flex size-5.5 shrink-0 items-center justify-center rounded-full border border-border-strong bg-bg-panel text-sm font-semibold text-text"
            >
              {i + 1}
            </span>
            <span className="flex min-w-0 flex-1 flex-col gap-0.75">
              <span className="text-md font-semibold leading-snug text-text [overflow-wrap:anywhere]">{section.title}</span>
              <span className="flex flex-wrap items-center gap-x-2 text-sm text-ink-500">
                <TierLabel tier={section.tier} />
                <span>{section.weight}% of the guide</span>
              </span>
            </span>
          </li>
        ))}
      </ol>
      <p className={NOTE}>Written from the materials you tick, as these sections. Their titles are written with it.</p>
    </div>
  );
}

function OutlineSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-hidden="true">
      <Skeleton width="60%" height={22} />
      <Skeleton height={12} radius="var(--r-xs)" />
      <Skeleton width="80%" height={14} />
      <Skeleton width="65%" height={14} />
      <Skeleton width="72%" height={14} />
    </div>
  );
}
