"use client";

/**
 * The two glass panels along the top (build spec U7–U10): the Lenses list on
 * the left, and what the open lens found on the right. A lens asks one
 * question of the whole map; every answer here is the server's
 * (`map.lenses`, `map.exams`, `map.bridges`).
 */
import React from "react";
import { cn } from "@/lib/cn";
import type { MapConcept } from "@/lib/graphMode/mapModel";
import type { BridgeFacts, LensKey } from "@/lib/graphMode/messages";
import { conceptMessage, examDateLabel } from "@/lib/graphMode/messages";
import { pct } from "@/lib/graphMode/model";
import { STAGES } from "@/lib/graphMode/status";
import { Corner, FoldButton, GLASS, GoButton, HEADING, MINI, Pane, PathIcon } from "./Cockpit";
import type { ExamView, GraphModeState } from "./useGraphMode";
import type { PaneKey } from "./useStage";

type Shared = { gm: GraphModeState; on: boolean; onHover: (key: PaneKey | null) => void };

type LensDef = { key: LensKey; name: string; icon: string; tile: string; open: string; text: string };

const LENSES: LensDef[] = [
  { key: "ready", name: "Ready now", icon: STAGES.ready.d, tile: "bg-info/13 text-info", open: "bg-info/13 shadow-[inset_0_0_0_var(--gm-stroke)_var(--info)]", text: "text-info" },
  { key: "exam", name: "By exam day", icon: "M4 6h16v14H4zM4 10h16M9 3v5M15 3v5M8 14h3", tile: "bg-ink-400/17 text-gm-exam", open: "bg-ink-400/17 shadow-[inset_0_0_0_var(--gm-stroke)_var(--gm-exam)]", text: "text-gm-exam" },
  { key: "bridges", name: "Bridges", icon: "M3 18h18M5 18v-5M19 18v-5M5 13c2.5-4.5 4.5-6 7-6s4.5 1.5 7 6M9.5 18v-6M14.5 18v-6", tile: "bg-state-progress/20 text-gm-bridge", open: "bg-state-progress/20 shadow-[inset_0_0_0_var(--gm-stroke)_var(--gm-bridge)]", text: "text-gm-bridge" },
];

const lensName = (key: LensKey) => LENSES.find((l) => l.key === key)!.name;

/** Each lens's counting subtitle (U7). The counts are the map payload's. */
function subtitles(gm: GraphModeState): Record<LensKey, string> {
  const l = gm.lenses;
  if (!l) return { ready: "", exam: "", bridges: "" };
  const bridges = gm.bridges.length;
  return {
    ready: `${l.ready.count} you can learn next`,
    exam: gm.exams.length ? `${l.exam.count} will slip before your exams` : "No exams on your calendar",
    bridges: bridges ? `${bridges} ${bridges === 1 ? "idea that carries" : "ideas that carry"} across courses` : "None found yet",
  };
}

/** Rows a lens result lists; its counts and the hub badges count everything (7.2). */
const LENS_ROWS = 3;
/** The Bridges result lists one more, as the prototype does. */
const BRIDGE_ROWS = 4;
const ROW = "flex w-full cursor-pointer items-center rounded-[--spacing(2)] border-0 bg-transparent text-left hover:bg-ink-700/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright";

export const LensPanel = React.memo(function LensPanel({ gm, on, onHover }: Shared) {
  const subs = subtitles(gm);
  const folded = gm.fold.lens;
  return (
    <Corner at="top-left">
      {folded ? (
        <Pane pane="lens" side="left" depth={1} delay={0.05} on={on} onHover={onHover} role="group" aria-label="Lenses, compressed" className={cn(GLASS, MINI, "left-5 top-5 gap-1 pl-3")}>
          <span className={cn(HEADING, "mr-1.5")}>Lens</span>
          {LENSES.map((l) => (
            <button data-testid={`graph-mode-lens-mini-${l.key}`}
              key={l.key}
              type="button"
              aria-label={l.name}
              aria-pressed={gm.lens === l.key}
              title={l.name}
              onClick={() => gm.setLens(l.key)}
              className={cn("grid size-8.5 cursor-pointer place-items-center rounded-md border-0 bg-white/34 hover:bg-white/70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright", l.text, gm.lens === l.key && l.open)}
            >
              <PathIcon d={l.icon} size={15} />
            </button>
          ))}
          <FoldButton folded name="Lenses" onClick={() => gm.toggleFold("lens")} />
        </Pane>
      ) : (
        <Pane as="section" pane="lens" side="left" depth={1} delay={0.05} on={on} onHover={onHover} aria-label="Lenses" data-testid="graph-mode-lenses" className={cn(GLASS, "absolute left-5 top-5 w-65.5 px-2 pb-2 pt-2.75")}>
          <div className="flex items-center justify-between pl-1.5 pr-0.5">
            <h2 className={HEADING}>Lenses</h2>
            <FoldButton folded={false} name="Lenses" onClick={() => gm.toggleFold("lens")} />
          </div>
          <div className="mt-1.25 flex flex-col gap-0.5">
          {LENSES.map((l) => (
            <button data-testid={`graph-mode-lens-${l.key}`}
              key={l.key}
              type="button"
              aria-pressed={gm.lens === l.key}
              onClick={() => gm.setLens(l.key)}
              className={cn(ROW, "gap-2.5 px-1.75 py-1.5", gm.lens === l.key && l.open)}
            >
              <span className={cn("grid size-7.5 flex-none place-items-center rounded-[--spacing(2.25)]", l.tile)}>
                <PathIcon d={l.icon} size={15} />
              </span>
              <span className="flex min-w-0 flex-col leading-[1.3]">
                <span className="text-md font-semibold">{l.name}</span>
                <span className="truncate text-(length:--gm-fs-note) text-text-muted">{subs[l.key]}</span>
              </span>
            </button>
          ))}
          </div>
        </Pane>
      )}
    </Corner>
  );
});

const Dot = ({ color, className }: { color?: string; className?: string }) => (
  <span aria-hidden="true" style={{ background: color }} className={cn("size-1.75 flex-none rounded-full", className)} />
);

/** A row that talks to the map (M36): pointing rings its concept and draws the line. */
function useRowTalk(gm: GraphModeState, key: string, ids: string[]) {
  const hovered = gm.rowFocus !== null && gm.rowFocus.join() === ids.join() && gm.rowKey === key;
  return {
    "data-row": key,
    "data-row-hover": hovered ? "1" : undefined,
    onPointerEnter: () => gm.pointRow(key, ids),
    onPointerLeave: () => gm.pointRow(null, null),
    onFocus: () => gm.pointRow(key, ids),
    onBlur: () => gm.pointRow(null, null),
  };
}

function ReadyRow({ gm, c, onOpen }: { gm: GraphModeState; c: MapConcept; onOpen: (id: string) => void }) {
  const talk = useRowTalk(gm, `ready:${c.id}`, [c.id]);
  const planned = gm.planned.has(c.id);
  return (
    <li {...talk} className="group flex items-center gap-2.5 rounded-md px-1.5 py-1.25 hover:bg-ink-700/5">
      <button data-testid="graph-mode-ready-row" data-node-id={c.id} type="button" onClick={() => gm.clov.say(conceptMessage(c))} className="flex min-w-0 flex-1 cursor-pointer flex-col border-0 bg-transparent p-0 text-left leading-[1.3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright">
        <span className="truncate text-md font-semibold">{c.name}</span>
        {/* Course, status, then what the concept opens up. Spacing separates
            them, not middots, and each reads as a sentence case phrase — the
            same words the concept card uses. */}
        <span className="mt-0.5 flex items-center gap-x-3 whitespace-nowrap text-(length:--gm-fs-note) text-text-muted">
          <span className="flex items-center gap-1.25">
            <Dot color={c.color} />
            {gm.courseName(c.courseId)}
          </span>
          <span>{c.st === "new" ? STAGES.new.name : `${pct(c.p)}%`}</span>
          {planned ? (
            <span className="font-semibold text-brand-forest">In your plan</span>
          ) : c.down ? (
            <span className="font-semibold text-info">Unlocks {c.down} more</span>
          ) : (
            <span>End of a branch</span>
          )}
        </span>
      </button>
      <GoButton label={`Open ${c.name}`} title="Open this concept" onClick={() => onOpen(c.id)} />
    </li>
  );
}

function ReadyRows({ gm, onOpen }: { gm: GraphModeState; onOpen: (id: string) => void }) {
  if (!gm.ready.length) {
    return <p className="mx-1.5 my-1 text-sm leading-snug text-text-dim">Nothing is ready to start yet. Finish what a new concept builds on and it shows up here.</p>;
  }
  return (
    <ul className="m-0 mt-1 flex list-none flex-col p-0">
      {gm.ready.slice(0, LENS_ROWS).map((c) => (
        <ReadyRow key={c.id} gm={gm} c={c} onOpen={onOpen} />
      ))}
    </ul>
  );
}

function ExamRow({ gm, c, now, then, onOpen }: { gm: GraphModeState; c: MapConcept; now: number; then: number; onOpen: (id: string) => void }) {
  const talk = useRowTalk(gm, `exam:${c.id}`, [c.id]);
  return (
    <li {...talk} className="group flex items-center gap-2.5 rounded-md px-1.5 py-1.25 hover:bg-ink-700/5">
      <button data-testid="graph-mode-exam-row" data-node-id={c.id} type="button" onClick={() => gm.clov.say(conceptMessage(c, "fading"))} className="flex min-w-0 flex-1 cursor-pointer flex-col gap-1.25 border-0 bg-transparent p-0 text-left leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright">
        <span className="flex items-baseline justify-between gap-2">
          <span className="truncate text-md font-semibold">{c.name}</span>
          <span className="flex-none text-(length:--gm-fs-note) tabular-nums text-text-muted">
            {pct(now)}% → <b className="font-bold text-gm-loss">{pct(then)}%</b>
          </span>
        </span>
        <span aria-hidden="true" className="my-0.5 flex h-1.75 overflow-hidden rounded-xs bg-ink-700/8">
          <span style={{ width: `${pct(then)}%`, background: c.color }} />
          <span
            style={{ width: `${Math.max(0, pct(now) - pct(then))}%` }}
            className="bg-(image:--gm-loss-hatch)"
          />
        </span>
      </button>
      <GoButton label={`Open ${c.name}`} title="Open this concept" onClick={() => onOpen(c.id)} />
    </li>
  );
}

function ExamChips({ gm, exam }: { gm: GraphModeState; exam: ExamView }) {
  if (gm.exams.length < 2) return null;
  return (
    <div role="group" aria-label="Exams" className="mx-1 mt-1.5 grid grid-cols-4 gap-1">
      {gm.exams.slice(0, 8).map((e) => {
        const color = gm.model.courses.get(e.course_id)?.color;
        const picked = e.id === exam.id;
        return (
          <button data-testid="graph-mode-exam-chip" data-exam-id={e.id}
            key={e.id}
            type="button"
            aria-pressed={picked}
            title={`${gm.courseName(e.course_id)} ${e.title}`}
            onClick={() => gm.pickExam(e.id)}
            style={picked ? { borderColor: color } : undefined}
            className={cn("flex min-w-0 cursor-pointer flex-col items-center gap-px rounded-[--spacing(2.25)] border border-gm-line bg-transparent px-0.5 py-1 leading-tight hover:bg-ink-700/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright", picked && "bg-white/72")}
          >
            <span className="flex max-w-full items-center gap-1 text-(length:--gm-fs-note) font-bold">
              <Dot color={color} className="size-1.5" />
              <span className="truncate">{gm.courseName(e.course_id)}</span>
            </span>
            <span className="text-(length:--gm-fs-tiny) text-text-muted">{examDateLabel(e.date)}</span>
          </button>
        );
      })}
    </div>
  );
}

function ExamRows({ gm, onOpen }: { gm: GraphModeState; onOpen: (id: string) => void }) {
  const exam = gm.exam;
  if (!exam) return <p className="mx-1.5 my-1 text-sm leading-snug text-text-dim">No exams on your calendar. Add one to an assignment list and this lens shows what would slip before it.</p>;
  const rows = (exam.lens?.rows ?? []).slice(0, LENS_ROWS);
  return (
    <>
      <ExamChips gm={gm} exam={exam} />
      <p className="mx-1.5 mb-1 mt-2.5 text-(length:--gm-fs-label) leading-[1.4] text-text-dim">
        {exam.coverage === "course" && `Covers all of ${gm.courseName(exam.course_id)}. `}
        {rows.length
          ? `In the ${exam.days} ${exam.days === 1 ? "day" : "days"} before it, these slip the most:`
          : "Nothing on it slips before then."}
      </p>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map((r) => {
          const c = gm.model.concepts.get(r.concept_id);
          return c ? <ExamRow key={c.id} gm={gm} c={c} now={r.now} then={r.then} onOpen={onOpen} /> : null;
        })}
      </ul>
    </>
  );
}

function BridgeRow({ gm, b, onOpen }: { gm: GraphModeState; b: BridgeFacts; onOpen: (id: string) => void }) {
  const point = (on: boolean) => gm.setBridgeHover(on ? b.id : null);
  return (
    <li
      data-testid="graph-mode-bridge-row"
      data-row={`bridge:${b.id}`}
      onPointerEnter={() => point(true)}
      onPointerLeave={() => point(false)}
      className="group flex items-center gap-2.5 rounded-md px-1.5 py-1.25 hover:bg-ink-700/5"
    >
      <button data-testid="graph-mode-bridge-point" type="button" onFocus={() => point(true)} onBlur={() => point(false)} onClick={() => gm.pointBridge(b)} className="flex min-w-0 flex-1 cursor-pointer flex-col border-0 bg-transparent p-0 text-left leading-[1.3] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright">
        <span className="flex items-center gap-1.5">
          <Dot color={b.learn.color} />
          <span className="truncate text-md font-semibold">{b.learn.name}</span>
          <span className="flex-none text-(length:--gm-fs-note) font-medium text-text-muted">{pct(b.learn.p)}%</span>
        </span>
        <span className="flex items-center gap-1.25 whitespace-nowrap text-(length:--gm-fs-note) text-text-muted">
          <PathIcon d="M4 18c3-7 6-10 11-10M12 5l3 3-3 3" size={12} width={2.4} className="flex-none text-gm-bridge" />
          <span className="truncate">from {b.known.name}</span>
          <span aria-hidden="true">·</span>
          <span className="flex-none">{gm.courseName(b.known.courseId)} · {pct(b.known.p)}%</span>
        </span>
        {b.why && <span className="text-(length:--gm-fs-note) leading-snug text-text-dim">{b.why}</span>}
      </button>
      <GoButton label={`Open ${b.learn.name}`} title="Open this concept" onClick={() => onOpen(b.learn.id)} />
    </li>
  );
}

function BridgeRows({ gm, onOpen }: { gm: GraphModeState; onOpen: (id: string) => void }) {
  if (!gm.bridges.length) return <p className="mx-1.5 my-1 text-sm leading-snug text-text-dim">None found yet.</p>;
  return (
    <>
      <p className="mx-1.5 mb-1.25 mt-0.75 text-sm leading-[1.45] text-text-dim">Point at one to see it on the map.</p>
      <ul className="m-0 flex list-none flex-col p-0">
        {gm.bridges.slice(0, BRIDGE_ROWS).map((b) => (
          <BridgeRow key={b.id} gm={gm} b={b} onOpen={onOpen} />
        ))}
      </ul>
    </>
  );
}

/** The lens result never reaches Clov under it: in a short window its list
 *  scrolls instead (468 = 20 above + 8 between + Clov's 420 + 20 below). */
const RESULT_FITS = "flex max-h-[calc(100dvh-468px)] flex-col";

/** The header's quiet note beside the title. */
function resultMeta(gm: GraphModeState, lens: LensKey): string {
  if (lens === "exam") return gm.exam ? (gm.exam.days === 0 ? "today" : `in ${gm.exam.days} ${gm.exam.days === 1 ? "day" : "days"}`) : "";
  return lens === "bridges" ? "same idea, two courses" : "";
}

/** What the open lens found (top right). `onOpen` opens a concept's card. */
export const LensResult = React.memo(function LensResult({ gm, on, onHover, onOpen }: Shared & { onOpen: (id: string) => void }) {
  const lens = gm.lens;
  if (!lens || gm.pending) return null;
  const title = lensName(lens);
  const meta = resultMeta(gm, lens);
  if (gm.fold.result) {
    return (
      <Corner at="top-right">
        <Pane pane="result" side="right" depth={1.2} delay={0.1} on={on} onHover={onHover} role="group" aria-label={`${title}, compressed`} className={cn(GLASS, MINI, "right-5 top-5")}>
          <span className={HEADING}>{title}</span>
          {meta && <span className="text-sm text-text-muted">{meta}</span>}
          <FoldButton folded name={title} onClick={() => gm.toggleFold("result")} />
        </Pane>
      </Corner>
    );
  }
  return (
    <Corner at="top-right">
      <Pane as="section" pane="result" side="right" depth={1.2} delay={0.1} on={on} onHover={onHover} aria-label={title} data-testid="graph-mode-lens-result" className={cn(GLASS, RESULT_FITS, "absolute right-5 top-5 w-80.5 px-2 pb-2 pt-2.75")}>
        <div className="flex flex-none items-center gap-1.5 pl-1.5 pr-0.5">
          <h2 className={HEADING}>{title}</h2>
          <span className="ml-auto whitespace-nowrap text-xs text-text-muted">{meta}</span>
          <FoldButton folded={false} name={title} onClick={() => gm.toggleFold("result")} />
        </div>
        <div data-gm-scroll className="min-h-0 overflow-y-auto [scrollbar-width:thin]">
          {lens === "ready" && <ReadyRows gm={gm} onOpen={onOpen} />}
          {lens === "exam" && <ExamRows gm={gm} onOpen={onOpen} />}
          {lens === "bridges" && <BridgeRows gm={gm} onOpen={onOpen} />}
        </div>
      </Pane>
    </Corner>
  );
});
