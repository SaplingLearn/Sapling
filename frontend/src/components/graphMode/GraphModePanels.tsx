"use client";

/**
 * The panels floating over the Graph Mode map: Lenses (top left), the open
 * lens's answer (top right), the Key (bottom right), Clov (bottom left) and
 * the concept card's map tools. Each reads `useGraphMode`'s state and calls back into it.
 */
import React from "react";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { pct } from "@/lib/graphMode/model";
import { KEY_ORDER, STAGES, isOnMap } from "@/lib/graphMode/status";
import { bridgeSentence } from "@/lib/graphMode/bridges";
import { examDateLabel } from "@/lib/graphMode/exams";
import type { Action } from "@/lib/graphMode/messages";
import { routeTo, traceChain } from "@/lib/graphMode/paths";
import { StatusTile } from "./StatusTile";
import type { GraphModeState, Lens } from "./useGraphMode";

export const PANEL = "absolute rounded-lg border border-border bg-bg-panel/95 shadow-lg backdrop-blur-sm";
const ROW = "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-bg-subtle focus-visible:outline-2 focus-visible:outline-accent";

const LENS_ICON: Record<Lens, string> = {
  ready: "M4 20h16M12 20v-7M12 13c0-3-2-5-5.5-5 0 3 2 5 5.5 5zM12 11c0-3 2-5 5.5-5 0 3-2 5-5.5 5z",
  exam: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  bridges: "M3 17c3-6 15-6 18 0M6 17v-3M18 17v-3M12 17v-5",
};

function PathIcon({ d, className }: { d: string; className?: string }) {
  return (
    <svg aria-hidden="true" width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} strokeLinecap="round" strokeLinejoin="round" className={className}>
      <path d={d} />
    </svg>
  );
}

function GoArrow() {
  return (
    <span aria-hidden="true" className="ml-auto grid size-6 shrink-0 place-items-center rounded-full border border-border text-text-dim group-hover:border-sap-600 group-hover:bg-sap-600 group-hover:text-ink-0">
      <PathIcon d="M5 12h14M13 6l6 6-6 6" />
    </span>
  );
}

const SHRINK = "M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7";
const GROW = "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7";
/** A compressed panel: one line where the panel was. */
const MINI = cn(PANEL, "flex items-center gap-1.5 rounded-xl py-1 pl-3.5 pr-1");

/** The compress / open button in a panel's corner, as in the design. */
function SizeButton({ mini, name, onClick }: { mini: boolean; name: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={`${mini ? "Open" : "Compress"} ${name}`}
      title={mini ? "Open" : "Compress"}
      onClick={onClick}
      className="grid size-6.5 shrink-0 place-items-center rounded-sm text-text-muted hover:bg-bg-subtle hover:text-text"
    >
      <PathIcon d={mini ? GROW : SHRINK} className="size-3.5" />
    </button>
  );
}

export function LensPanel({ gm }: { gm: GraphModeState }) {
  const [mini, setMini] = React.useState(false);
  const next = gm.exams[0];
  const rows: { key: Lens; name: string; sub: string }[] = [
    { key: "ready", name: "Ready now", sub: gm.ready.length ? `${[...gm.model.concepts.values()].filter((c) => c.ready).length} with nothing in the way` : "Nothing is waiting on you" },
    { key: "exam", name: "By exam day", sub: next ? `${gm.courseName(next.courseId)} ${next.title} · ${examDateLabel(next.due)}` : "No exams on your calendar" },
    { key: "bridges", name: "Bridges", sub: gm.bridges.length ? `${gm.bridges.length} idea${gm.bridges.length > 1 ? "s" : ""} you know from another course` : "None found yet" },
  ];
  if (mini) {
    return (
      <div role="group" aria-label="Lenses, compressed" className={cn(MINI, "left-5 top-5")}>
        <h2 className="mr-1 text-xs font-semibold uppercase tracking-wide text-text-muted">Lens</h2>
        {rows.map((l) => (
          <button
            key={l.key}
            type="button"
            aria-label={l.name}
            title={l.name}
            aria-pressed={gm.lens === l.key}
            onClick={() => gm.setLens(l.key)}
            className={cn(
              "grid size-7 place-items-center rounded-md text-sap-700 hover:bg-bg-subtle",
              gm.lens === l.key && "bg-sap-50 ring-1 ring-sap-200",
            )}
          >
            <PathIcon d={LENS_ICON[l.key]} />
          </button>
        ))}
        <SizeButton mini name="Lenses" onClick={() => setMini(false)} />
      </div>
    );
  }
  return (
    <section aria-label="Lenses" className={cn(PANEL, "left-5 top-5 w-64 p-2")}>
      <div className="flex items-center pb-1 pl-1.5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">Lenses</h2>
        <span className="ml-auto" />
        <SizeButton mini={false} name="Lenses" onClick={() => setMini(true)} />
      </div>
      {rows.map((l) => (
        <button
          key={l.key}
          type="button"
          aria-pressed={gm.lens === l.key}
          onClick={() => gm.setLens(l.key)}
          className={cn(ROW, gm.lens === l.key && "bg-sap-50 ring-1 ring-sap-200")}
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-md bg-sap-100 text-sap-700">
            <PathIcon d={LENS_ICON[l.key]} />
          </span>
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="text-md font-semibold text-text">{l.name}</span>
            <span className="truncate text-xs text-text-muted">{l.sub}</span>
          </span>
        </button>
      ))}
    </section>
  );
}

function ReadyRows({ gm, onFocus }: { gm: GraphModeState; onFocus: (id: string) => void }) {
  if (!gm.ready.length) return <p className="px-2 text-sm text-text-muted">Everything you can start needs something underneath first.</p>;
  return (
    <>
      {gm.ready.map((c) => (
        <button key={c.id} type="button" className={cn(ROW, "group")} onClick={() => onFocus(c.id)}>
          <StatusTile stage={gm.stages.get(c.id) ?? "ready"} />
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-md font-medium text-text">{c.name}</span>
            <span className="truncate text-xs text-text-muted">{gm.courseName(c.courseId)}{c.down ? ` · opens ${c.down} more` : ""}</span>
          </span>
          <GoArrow />
        </button>
      ))}
    </>
  );
}

function ExamRows({ gm, onFocus }: { gm: GraphModeState; onFocus: (id: string) => void }) {
  const exam = gm.exam;
  if (!exam) return <p className="px-2 text-sm text-text-muted">Add your exam dates to the calendar and this shows what slips before each one.</p>;
  return (
    <>
      <div role="group" aria-label="Exam" className="mb-2 grid grid-cols-4 gap-1">
        {gm.exams.slice(0, 4).map((e) => (
          <button
            key={e.id}
            type="button"
            aria-pressed={e.id === exam.id}
            onClick={() => gm.setExamId(e.id)}
            className={cn("flex flex-col items-center rounded-md border border-border px-1 py-1 text-2xs leading-tight text-text-dim", e.id === exam.id && "border-sap-300 bg-sap-50 text-text")}
          >
            <span className="font-semibold">{gm.courseName(e.courseId)}</span>
            <span>{examDateLabel(e.due)}</span>
          </button>
        ))}
      </div>
      <p className="px-1 pb-1.5 text-sm text-text-dim">
        {gm.slips.length ? `In the ${exam.days} days before it, these slip the most:` : "Nothing on it slips before then."}
      </p>
      {gm.slips.map((r) => {
        const colour = gm.model.concepts.get(r.concept.id)?.color ?? "var(--sap-500)";
        return (
          <button key={r.concept.id} type="button" className={cn(ROW, "group flex-col items-stretch gap-1")} onClick={() => onFocus(r.concept.id)}>
            <span className="flex items-baseline gap-2">
              <span className="truncate text-md font-medium text-text">{r.concept.name}</span>
              <span className="ml-auto shrink-0 text-xs text-text-muted">{pct(r.now)}% → <b className="text-text">{pct(r.then)}%</b></span>
            </span>
            <span aria-hidden="true" className="relative h-1.5 overflow-hidden rounded-full bg-bg-subtle">
              <span className="absolute inset-y-0 left-0 rounded-full" style={{ width: `${pct(r.then)}%`, background: colour }} />
              <span
                className="absolute inset-y-0 opacity-50"
                style={{ left: `${pct(r.then)}%`, width: `${pct(r.now - r.then)}%`, background: `repeating-linear-gradient(135deg, ${colour} 0 2px, transparent 2px 4px)` }}
              />
            </span>
          </button>
        );
      })}
    </>
  );
}

function BridgeRows({ gm, onFocus }: { gm: GraphModeState; onFocus: (id: string) => void }) {
  if (!gm.bridges.length) return <p className="px-2 text-sm text-text-muted">No concept shows up in two of your courses yet.</p>;
  return (
    <>
      <p className="px-1 pb-1.5 text-sm text-text-dim">Point at one to see it on the map.</p>
      {gm.bridges.slice(0, 4).map((b) => (
        <button
          key={`${b.strong.id}>${b.weak.id}`}
          type="button"
          className={cn(ROW, "group")}
          onPointerEnter={() => gm.setBridgeHover(b)}
          onPointerLeave={() => gm.setBridgeHover(null)}
          onFocus={() => gm.setBridgeHover(b)}
          onBlur={() => gm.setBridgeHover(null)}
          onClick={() => {
            onFocus(b.weak.id);
            gm.say({ label: `the bridge to ${b.weak.name}`, focus: [b.strong.id, b.weak.id], text: bridgeSentence(b, gm.courseName), chips: [{ label: `Learn it from ${gm.courseName(b.strong.courseId)}`, action: { kind: "learn", id: b.weak.id } }] });
          }}
        >
          <span className="flex min-w-0 flex-col leading-tight">
            <span className="truncate text-md font-medium text-text">to {b.weak.name} <span className="font-normal text-text-muted">{pct(b.weak.p)}%</span></span>
            <span className="truncate text-xs text-text-muted">from {gm.courseName(b.strong.courseId)} · {pct(b.strong.p)}%</span>
          </span>
          <GoArrow />
        </button>
      ))}
    </>
  );
}

const LENS_TITLE: Record<Lens, string> = { ready: "Ready now", exam: "By exam day", bridges: "Bridges" };

/** The line beside the open lens's title: how much it found. */
function lensMeta(gm: GraphModeState): string {
  if (gm.lens === "ready") {
    const all = [...gm.model.concepts.values()].filter((c) => c.ready).length;
    return all ? `top ${gm.ready.length} of ${all}` : "";
  }
  if (gm.lens === "exam") return gm.exam ? (gm.exam.days === 0 ? "today" : `in ${gm.exam.days} day${gm.exam.days === 1 ? "" : "s"}`) : "";
  return "same idea, two courses";
}

export function LensDetail({ gm, onFocus }: { gm: GraphModeState; onFocus: (id: string) => void }) {
  const [mini, setMini] = React.useState(false);
  if (!gm.lens) return null;
  const title = LENS_TITLE[gm.lens];
  const meta = lensMeta(gm);
  if (mini) {
    return (
      <div role="group" aria-label={`${title}, compressed`} className={cn(MINI, "right-5 top-5")}>
        <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{title}</h2>
        {meta && <span className="whitespace-nowrap text-sm text-text-muted">{meta}</span>}
        <SizeButton mini name={title} onClick={() => setMini(false)} />
      </div>
    );
  }
  return (
    <section aria-label={title} className={cn(PANEL, "right-5 top-5 w-76 p-2")}>
      <div className="flex items-center gap-1.5 pb-1.5 pl-1.5">
        <h2 className="text-xs font-semibold uppercase tracking-wide text-text-muted">{title}</h2>
        <span className="ml-auto whitespace-nowrap text-xs text-text-muted">{meta}</span>
        <SizeButton mini={false} name={title} onClick={() => setMini(true)} />
        <button type="button" aria-label="Close lens" title="Close" onClick={() => gm.setLens(null)} className="grid size-6.5 shrink-0 place-items-center rounded-sm text-text-muted hover:bg-bg-subtle hover:text-text">
          <Icon name="close" size={13} />
        </button>
      </div>
      {gm.lens === "ready" && <ReadyRows gm={gm} onFocus={onFocus} />}
      {gm.lens === "exam" && <ExamRows gm={gm} onFocus={onFocus} />}
      {gm.lens === "bridges" && <BridgeRows gm={gm} onFocus={onFocus} />}
    </section>
  );
}

export function KeyPanel({ gm }: { gm: GraphModeState }) {
  const counts = new Map<string, number>();
  for (const s of gm.stages.values()) counts.set(s, (counts.get(s) ?? 0) + 1);
  const active = gm.tool.kind === "key" ? gm.tool.stage : null;
  return (
    <section aria-label="Key" className={cn(PANEL, "bottom-5 right-5 w-72 p-2")}>
      <h2 className="px-1.5 pb-1 text-xs font-semibold uppercase tracking-wide text-text-muted">Key</h2>
      <div className="grid grid-cols-2 gap-0.5">
        {KEY_ORDER.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={active === s}
            title={STAGES[s].why(false)}
            onClick={() => gm.pickKey(s)}
            className={cn("flex items-center gap-2 rounded-md px-1.5 py-1 text-left text-sm text-text hover:bg-bg-subtle", active === s && "bg-sap-50 ring-1 ring-sap-200")}
          >
            <StatusTile stage={s} />
            <span className={cn("truncate", !isOnMap(s) && "text-text-dim")}>{STAGES[s].name}</span>
            <span className="ml-auto text-xs text-text-muted">{counts.get(s) ?? 0}</span>
          </button>
        ))}
      </div>
      <p className="px-1.5 pt-1.5 text-2xs text-text-muted">The top four show on the map. The same statuses as Study.</p>
    </section>
  );
}

export function ClovPanel({ gm, onAction, canLearn = true }: { gm: GraphModeState; onAction: (a: Action) => void; canLearn?: boolean }) {
  const m = gm.message;
  const chips = canLearn ? m.chips : m.chips.filter((c) => c.action.kind !== "learn");
  return (
    <section aria-label="Clov" aria-live="polite" className={cn(PANEL, "bottom-5 left-5 w-80 p-3")}>
      <div className="flex items-center gap-2 pb-1.5 text-sap-700">
        <Icon name="clover" size={18} />
        <span className="text-sm font-semibold">Clov</span>
        <span className="truncate text-xs text-text-muted">on {m.label}</span>
      </div>
      <p className="text-md leading-snug text-text" data-testid="graph-mode-clov-text">{m.text}</p>
      {chips.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-2.5">
          {chips.map((c, i) => (
            <button
              key={c.label}
              type="button"
              onClick={() => onAction(c.action)}
              className={cn("rounded-full border px-3 py-1 text-sm font-medium", i === 0 ? "border-sap-600 bg-sap-600 text-ink-0 hover:bg-sap-700" : "border-border bg-bg-panel text-text hover:bg-bg-subtle")}
            >
              {c.label}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

type ToolAction = Extract<Action, { kind: "route" | "trace" | "whatif" }>["kind"];

/**
 * Graph Mode's own actions on a concept's card (ConceptCard's `tools`):
 * each one that has an answer for this concept. Choosing one closes the card
 * so the map shows the answer, and Clov says it.
 */
export function CardMapTools({ gm, id, onPick }: { gm: GraphModeState; id: string; onPick: () => void }) {
  const c = gm.model.concepts.get(id);
  if (!c) return null;
  const items: { kind: ToolAction; label: string }[] = [];
  if (routeTo(gm.model, id)) items.push({ kind: "route", label: "Route here" });
  if (traceChain(gm.model, id)) items.push({ kind: "trace", label: "What's under this?" });
  if (c.st !== "mastered") items.push({ kind: "whatif", label: "What if I master this?" });
  if (!items.length) return null;
  return (
    <section aria-label="On the map" data-testid="graph-mode-card-tools">
      <h4 className="m-0 mb-1 label-micro">On the map</h4>
      <ul className="m-0 flex list-none flex-col p-0">
        {items.map((it) => (
          <li key={it.kind}>
            <button
              type="button"
              onClick={() => {
                onPick();
                gm.act({ kind: it.kind, id });
              }}
              className="flex w-full cursor-pointer items-center justify-between gap-2 border-0 bg-transparent px-0 py-1 text-left text-sm hover:text-accent"
            >
              {it.label}
              <span className="text-text-muted"><Icon name="chev" size={12} /></span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
