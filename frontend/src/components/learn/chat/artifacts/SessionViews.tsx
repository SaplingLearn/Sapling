"use client";
// The session's own artifacts: the plan, the summary, the map, a material
// (Artifacts.dc.html "Session summary", "Concept map", "Material"; the plan is
// Tutor plans board 2, in PlanView.tsx).
//
// The summary reads the session's route back: each concept with a marker and
// a meter in its mastery tier's colour, from → to. It lays out by the pane's
// width (`@container`), not the viewport's.
import React from "react";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { TIER_TONE, tierInk } from "../ConceptTile";
import { meterTier } from "../../tutor/TutorPages";
import { Block, Body, Counter } from "./Block";
import { KIND, type Artifact, type ConceptRow } from "./model";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

const tone = (score: number | null, ladder: boolean) => TIER_TONE[meterTier(score, ladder)] ?? "var(--state-neutral)";
const pct = (score: number | null | undefined) => (score == null ? 0 : Math.round(Math.max(0, Math.min(1, score)) * 100));

/** How far a concept is known: a track filled in its tier's colour. With a
 *  `start`, a tick marks where it began, so the gain (or the slip) shows. */
function Meter({ score, start, ladder }: { score: number | null; start?: number | null; ladder: boolean }) {
  const to = pct(score);
  const from = start == null ? null : pct(start);
  return (
    <span className="relative block h-1.5 w-full overflow-hidden rounded-full bg-bg-soft" aria-hidden="true">
      {from != null && from > to && (
        <i className="absolute inset-y-0 left-0 rounded-full bg-[color-mix(in_srgb,var(--state-struggle)_28%,transparent)]" style={{ width: `${from}%` }} />
      )}
      <i className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${to}%`, background: tone(score, ladder) }} />
      {from != null && from > 0 && from < 100 && (
        <i className="absolute inset-y-0 w-0.5 -translate-x-1/2 bg-text-dim" style={{ left: `${from}%` }} />
      )}
    </span>
  );
}

/** A row's marker: brand-green when it moved up, plain otherwise. */
function Marker({ up, children }: { up: boolean; children: React.ReactNode }) {
  return (
    <span aria-hidden="true" className={cn("relative z-(--z-raised) grid size-7 flex-none place-items-center rounded-full text-sm font-bold tabular-nums",
      up ? "bg-brand-forest text-text-on-fill" : "bg-bg-soft text-text-dim")}>
      {children}
    </span>
  );
}

/** One concept read back: its marker, then the concept. */
function Stop({ marker, current, testId, children }: { marker: React.ReactNode; current?: boolean; testId?: string; children: React.ReactNode }) {
  return (
    <li className="relative">
      <div className={cn("flex w-full items-start gap-3 rounded-md border px-3 py-2.5 text-left font-sans",
        current ? "border-brand-forest bg-bg-panel shadow-sm" : "border-transparent")} data-testid={testId}>
        {marker}<span className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">{children}</span>
      </div>
    </li>
  );
}

/** A concept's name and its state tag; its level and meter under it in a
 *  narrow pane, in a column of their own beside it in a wide one. */
function ConceptLine({ name, tag, level, meter }: {
  name: string;
  tag: React.ReactNode;
  level: React.ReactNode;
  meter: React.ReactNode;
}) {
  return (
    <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 @md:grid-cols-[minmax(0,1fr)_minmax(--spacing(48),--spacing(72))]">
      <span className="min-w-0 text-md leading-tight font-semibold text-text [overflow-wrap:anywhere]">{name}</span>
      <span className="justify-self-end @md:hidden">{tag}</span>
      <span className="col-span-2 flex flex-col gap-1.5 @md:col-span-1 @md:col-start-2 @md:row-start-1">
        <span className="flex items-center justify-between gap-2">
          <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{level}</span>
          <span className="hidden @md:inline-flex">{tag}</span>
        </span>
        {meter}
      </span>
    </span>
  );
}

function Tag({ children, on }: { children: React.ReactNode; on?: boolean }) {
  return (
    <span className={cn("inline-flex h-5 flex-none items-center rounded-full px-2 text-sm font-semibold whitespace-nowrap",
      on ? "bg-brand-forest text-text-on-fill" : "bg-bg-soft text-text-dim")}>{children}</span>
  );
}

/** A view's headline, in the reader's serif under a small label. */
function Headline({ eyebrow, title, children }: { eyebrow: string; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="label-micro">{eyebrow}</span>
      <h3 className="m-0 h-serif text-2xl [overflow-wrap:anywhere]">{title}</h3>
      {children}
    </div>
  );
}

export const SUMMARY_COPY = {
  ended: "Where each concept ended up",
  nextTime: "Next time",
  still: "Nothing changed level this session",
  moved: (names: string[]) => `${names.join(", ")} moved up`,
  eyebrow: "What moved",
  readouts: "This session in numbers",
  graded: "graded checks",
  graded1: "graded check",
  firstTime: "right first time",
  hints: "hints used",
  up: "Up a level",
  down: "Slipped",
  held: "Held",
};

type Move = "up" | "down" | "held";

/** Three numbers side by side: the session's readouts. */
function Readouts({ items }: { items: { value: number; note: string }[] }) {
  return (
    <dl aria-label={SUMMARY_COPY.readouts} className="m-0 grid grid-cols-3 overflow-hidden rounded-md border border-border bg-bg-subtle">
      {items.map((it) => (
        <div key={it.note} className="flex min-w-0 flex-col-reverse justify-end gap-1 border-r border-border px-3 py-3 last:border-r-0 @md:px-4">
          <dt className="text-sm leading-tight font-semibold text-text-muted">{it.note}</dt>
          <dd className="m-0 h-serif text-3xl leading-none tabular-nums">{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

const MOVE_MARK: Record<Move, React.ReactNode> = {
  up: <Icon name="up" size={14} />,
  down: <span className="grid rotate-180"><Icon name="up" size={14} /></span>,
  held: <i className="block h-0.5 w-2.5 rounded-full bg-current" />,
};

/** A concept's level, read back: from → to when it changed, else where it stayed. */
function Change({ from, to, toInk }: { from: string | null; to: string; toInk: string }) {
  if (from == null) return <span className={toInk}>{to}</span>;
  return (
    <>
      <span className="text-text-muted">{from}</span>
      <span className="px-1 text-text-muted" aria-hidden="true">→</span>
      <span className="sr-only"> to </span>
      <span className={cn("font-semibold", toInk)}>{to}</span>
    </>
  );
}

export function SummaryView({ a, word }: { a: Of<"summary">; word: (score: number | null) => string }) {
  const move = (r: ConceptRow): Move =>
    r.start == null || word(r.start) === word(r.score) ? "held" : (r.score ?? 0) >= r.start ? "up" : "down";
  const moved = a.rows.filter((r) => move(r) === "up");
  const stats = a.stats;
  return (
    <div className="@container">
      <Block tone={KIND.summary.tone} icon={KIND.summary.icon} label="Session summary" testId="artifact-summary"
        actions={<Counter>{a.rows.length} {a.rows.length === 1 ? "concept" : "concepts"}</Counter>}>
        <Body className="gap-5 @md:px-6 @md:py-5">
          <Headline eyebrow={SUMMARY_COPY.eyebrow} title={moved.length > 0 ? SUMMARY_COPY.moved(moved.map((r) => r.name)) : SUMMARY_COPY.still}>
            {a.recap && <p className="m-0 mt-1 body-serif text-lg text-text-dim" data-testid="artifact-summary-recap">{a.recap}</p>}
          </Headline>
          {stats && (
            <Readouts items={[
              { value: stats.graded, note: stats.graded === 1 ? SUMMARY_COPY.graded1 : SUMMARY_COPY.graded },
              { value: stats.firstTime, note: SUMMARY_COPY.firstTime },
              { value: stats.hints, note: SUMMARY_COPY.hints },
            ]} />
          )}
          <section aria-label={SUMMARY_COPY.ended} className="flex flex-col gap-2">
            <span className="label-micro">{SUMMARY_COPY.ended}</span>
            <ol className="m-0 flex list-none flex-col gap-2 p-0">
              {a.rows.map((r) => {
                const m = move(r);
                return (
                  <Stop key={r.id} current={m === "up"} testId={`artifact-summary-row-${r.id}`}
                    marker={<Marker up={m === "up"}>{MOVE_MARK[m]}</Marker>}>
                    <ConceptLine name={r.name} tag={<Tag on={m === "up"}>{SUMMARY_COPY[m]}</Tag>}
                      level={<Change from={m === "held" ? null : word(r.start ?? null)} to={word(r.score)} toInk={tierInk(r.score, a.ladder)} />}
                      meter={<Meter score={r.score} start={m === "held" ? null : r.start} ladder={a.ladder} />} />
                  </Stop>
                );
              })}
            </ol>
          </section>
          {/* the close's own next-time line; none, no block (never a fixed line in its place) */}
          {a.nextTime && (
            <div className="flex gap-3 rounded-md border border-sap-200 bg-sap-50 px-4 py-3.5">
              <span className="grid size-7 flex-none place-items-center rounded-full bg-sap-100 text-brand-forest" aria-hidden="true"><Icon name="art-bulb" size={15} /></span>
              <div className="flex min-w-0 flex-col gap-1">
                <span className="label-micro font-bold text-sap-900">{SUMMARY_COPY.nextTime}</span>
                <p className="m-0 body-serif text-lg text-text" data-testid="artifact-summary-next">{a.nextTime}</p>
              </div>
            </div>
          )}
        </Body>
      </Block>
    </div>
  );
}

// The views live in their own files; re-exported here for existing imports.
export { MapView, materialCount, MaterialView } from "./MapMaterialViews";
export { PLAN_COPY, PlanView, type PlanContext } from "./PlanView";
