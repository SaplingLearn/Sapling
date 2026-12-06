"use client";
// The session's own artifacts: the plan, the summary, the map, a material
// (Artifacts.dc.html "Plan", "Session summary", "Concept map", "Material").
//
// The plan and the summary share one language: an ordered route of concepts,
// each with a marker (where it sits in the session) and a meter in its mastery
// tier's colour (how well it is known). The plan reads the route forward
// (done, now, next); the summary reads it back (from → to). Both lay out by
// the pane's width (`@container`), not the viewport's.
import React from "react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui";
import { Icon } from "@/components/Icon";
import { conceptStatus, TIER_TONE } from "../ConceptTile";
import { meterTier } from "../../tutor/TutorPages";
import { Block, Body, Counter } from "./Block";
import { KIND, type Artifact, type ConceptRow } from "./model";

type Of<K extends Artifact["kind"]> = Extract<Artifact, { kind: K }>;

/** A tier's text ink (the map's tiers; `TIER_TONE` is the fill). */
const INK: Record<string, string> = { mastered: "text-sap-600", learning: "text-warn", struggling: "text-err" };
const ink = (score: number | null, ladder: boolean) => INK[meterTier(score, ladder)] ?? "text-text-muted";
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

type MarkerState = "done" | "now" | "next" | "plain";

/** A stop's marker: a check when done, its number otherwise; the one being
 *  taught is ringed in the brand's green. */
function Marker({ n, state, children }: { n: number; state: MarkerState; children?: React.ReactNode }) {
  return (
    <span aria-hidden="true" className={cn("relative z-[1] grid size-7 flex-none place-items-center rounded-full text-sm font-bold tabular-nums",
      state === "done" && "bg-brand-forest text-text-on-fill",
      state === "now" && "bg-sap-100 text-brand-forest ring-2 ring-brand-forest ring-offset-2 ring-offset-bg-panel",
      state === "next" && "border border-border-strong bg-bg-panel text-text-muted",
      state === "plain" && "bg-bg-soft text-text-dim")}>
      {children ?? (state === "done" ? <Icon name="check" size={14} /> : n)}
    </span>
  );
}

/** One stop on the route: its marker, then the concept; a button when it can
 *  be gone to. The rail runs down from each marker to the next. */
function Stop({ marker, rail, current, onClick, testId, label, children }: {
  marker: React.ReactNode;
  /** The rail under this stop: travelled (solid) or ahead (dashed); none on the last. */
  rail: "travelled" | "ahead" | null;
  current?: boolean;
  onClick?: () => void;
  testId?: string;
  label?: string;
  children: React.ReactNode;
}) {
  const cls = cn("flex w-full items-start gap-3 rounded-md border px-3 py-2.5 text-left font-sans",
    current ? "border-brand-forest bg-bg-panel shadow-sm" : "border-transparent",
    onClick && "cursor-pointer motion-safe:transition-colors hover:bg-bg-subtle focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent");
  const inner = <>{marker}<span className="flex min-w-0 flex-1 flex-col gap-1.5 pt-0.5">{children}</span></>;
  return (
    <li className="relative">
      {rail && (
        <span aria-hidden="true" className={cn("absolute top-[42px] -bottom-[4px] left-[25px] border-l-2",
          rail === "travelled" ? "border-brand-forest" : "border-dashed border-border-strong")} />
      )}
      {onClick
        ? <button type="button" className={cls} onClick={onClick} data-testid={testId} aria-current={current ? "step" : undefined} aria-label={label}>{inner}</button>
        : <div className={cls} data-testid={testId} aria-current={current ? "step" : undefined}>{inner}</div>}
    </li>
  );
}

/** A concept's name and its state tag; its level and meter under it in a
 *  narrow pane, in a column of their own beside it in a wide one. */
function ConceptLine({ name, big, dim, tag, level, meter }: {
  name: string;
  big?: boolean;
  dim?: boolean;
  tag: React.ReactNode;
  level: React.ReactNode;
  meter: React.ReactNode;
}) {
  return (
    <span className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 @md:grid-cols-[minmax(0,1fr)_minmax(12rem,18rem)]">
      <span className={cn("min-w-0 font-semibold [overflow-wrap:anywhere]", big ? "text-lg leading-snug" : "text-md leading-tight", dim ? "text-text-dim" : "text-text")}>{name}</span>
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

const TAG: Record<ConceptRow["state"], string> = { done: "Checked", now: "Now", next: "Next", skipped: "Not checked" };
const SEG: Record<ConceptRow["state"], string> = { done: "bg-brand-forest", now: "bg-sap-300", next: "bg-bg-soft", skipped: "bg-bg-soft" };
/** The plan has moved past this concept, with a graded answer or without one. */
const passed = (r: ConceptRow) => r.state === "done" || r.state === "skipped";

/** The plan's concepts, a segment per concept, as the Flashcards deck marks progress. */
function Segments({ rows }: { rows: ConceptRow[] }) {
  return (
    <span className="flex gap-[3px]" aria-hidden="true">
      {rows.map((r) => <i key={r.id} className={cn("h-1.5 flex-1 rounded-full", SEG[r.state])} />)}
    </span>
  );
}

export const PLAN_COPY = {
  forSession: "This session",
  map: "See on your map",
  left: "Click a concept to go straight to it.",
  done: "All done. Wrap up when you’re ready.",
  unchecked: "Some concepts had no question ready, so they weren’t checked. Your skill levels only move on a checked one.",
  through: "You’ve been through today’s plan",
  end: "End of the plan",
  onNow: "You’re on",
  upFirst: "Up first",
  finished: "All done",
  allDone: "Today’s plan is done",
  route: "Today’s concepts, in order",
  where: (n: number, of: number, done: number) =>
    of === 1 ? "The one concept today" : done === 0 ? `Concept ${n} of ${of}` : `Concept ${n} of ${of} · ${done} checked`,
};

/** Where the student is on the route: the concept being taught, else the first still to come. */
function planHeadline(rows: ConceptRow[], done: number): { eyebrow: string; title: string; sub: string } {
  if (done === rows.length) return { eyebrow: PLAN_COPY.finished, title: PLAN_COPY.allDone, sub: `${done} of ${rows.length} checked` };
  if (rows.every(passed)) return { eyebrow: PLAN_COPY.end, title: PLAN_COPY.through, sub: `${done} of ${rows.length} checked` };
  const now = rows.findIndex((r) => r.state === "now");
  const at = Math.max(0, now >= 0 ? now : rows.findIndex((r) => r.state === "next"));
  return { eyebrow: now >= 0 ? PLAN_COPY.onNow : PLAN_COPY.upFirst, title: rows[at].name, sub: PLAN_COPY.where(at + 1, rows.length, done) };
}

export function PlanView({ a, onConcept, onMap }: { a: Of<"plan">; onConcept?: (id: string) => void; onMap?: () => void }) {
  const done = a.rows.filter((r) => r.state === "done").length;
  const note = done === a.rows.length ? PLAN_COPY.done : a.rows.every(passed) ? PLAN_COPY.unchecked : onConcept ? PLAN_COPY.left : null;
  const head = planHeadline(a.rows, done);
  return (
    <div className="@container">
      <Block tone={KIND.plan.tone} icon={KIND.plan.icon} label="Plan" title={a.goal ?? PLAN_COPY.forSession} testId="artifact-plan"
        actions={<Counter>{done}/{a.rows.length} checked</Counter>}
        footer={note ? <span>{note}</span> : undefined}>
        <Body className="gap-4 @md:px-6 @md:py-5">
          <Headline eyebrow={head.eyebrow} title={head.title}>
            <p className="m-0 text-md text-text-muted">{head.sub}</p>
          </Headline>
          <Segments rows={a.rows} />
          <ol aria-label={PLAN_COPY.route} className="m-0 flex list-none flex-col gap-2 p-0">
            {a.rows.map((r, i) => {
              const status = conceptStatus(r.score, a.ladder);
              return (
                <Stop key={r.id} current={r.state === "now"} testId={`artifact-plan-${r.id}`}
                  marker={<Marker n={i + 1} state={r.state === "skipped" ? "next" : r.state} />}
                  rail={i === a.rows.length - 1 ? null : passed(r) ? "travelled" : "ahead"}
                  onClick={onConcept ? () => onConcept(r.id) : undefined}
                  label={onConcept ? `${i + 1}. ${r.name}: ${TAG[r.state]}, ${status}` : undefined}>
                  <ConceptLine name={r.name} big={r.state === "now"} dim={passed(r)}
                    tag={<Tag on={r.state === "now"}>{TAG[r.state]}</Tag>}
                    level={<span className={ink(r.score, a.ladder)}>{status}</span>}
                    meter={<Meter score={r.score} ladder={a.ladder} />} />
                </Stop>
              );
            })}
          </ol>
          {onMap && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={onMap} data-testid="artifact-plan-map">
                <Icon name="art-map" size={15} />{PLAN_COPY.map}
              </Button>
            </div>
          )}
        </Body>
      </Block>
    </div>
  );
}

export const SUMMARY_COPY = {
  ended: "Where each concept ended up",
  nextTime: "Next time",
  pickUp: "Start with the concept you were on: the plan picks up where it left off.",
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
                  <Stop key={r.id} rail={null} current={m === "up"} testId={`artifact-summary-row-${r.id}`}
                    marker={<Marker n={0} state={m === "up" ? "done" : "plain"}>{MOVE_MARK[m]}</Marker>}>
                    <ConceptLine name={r.name} tag={<Tag on={m === "up"}>{SUMMARY_COPY[m]}</Tag>}
                      level={<Change from={m === "held" ? null : word(r.start ?? null)} to={word(r.score)} toInk={ink(r.score, a.ladder)} />}
                      meter={<Meter score={r.score} start={m === "held" ? null : r.start} ladder={a.ladder} />} />
                  </Stop>
                );
              })}
            </ol>
          </section>
          <div className="flex gap-3 rounded-md border border-sap-200 bg-sap-50 px-4 py-3.5">
            <span className="grid size-7 flex-none place-items-center rounded-full bg-sap-100 text-brand-forest" aria-hidden="true"><Icon name="art-bulb" size={15} /></span>
            <div className="flex min-w-0 flex-col gap-1">
              <span className="label-micro font-bold text-sap-900">{SUMMARY_COPY.nextTime}</span>
              <p className="m-0 body-serif text-lg text-text" data-testid="artifact-summary-next">{a.nextTime || SUMMARY_COPY.pickUp}</p>
            </div>
          </div>
        </Body>
      </Block>
    </div>
  );
}

// The views live in their own files; re-exported here for existing imports.
export { MapView, materialCount, MaterialView } from "./MapMaterialViews";
