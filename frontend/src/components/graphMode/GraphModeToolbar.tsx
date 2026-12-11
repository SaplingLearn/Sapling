"use client";

/**
 * The bar along the bottom of Graph Mode (build spec U13, U15, U16, U18):
 * Exit, search, What if, the lasso, Hide/Show panels, compress all, zoom and
 * the Course | Mastery switch. The bar for the tool in use (a route, a
 * what-if, a circled set) sits just above it; the toast sits at the top.
 */
import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/cn";
import { dashboardHref, forgetDashboardOrigin, markExitToDashboard, readDashboardOrigin } from "@/lib/graphMode/href";
import type { MapConcept } from "@/lib/graphMode/mapModel";
import { minutesLabel, pct } from "@/lib/graphMode/model";
import { Corner, FOG, Pane, PathIcon, SMALL_BUTTON } from "./Cockpit";
import { LASSO_MAX, LASSO_MIN, type GraphModeState } from "./useGraphMode";
import type { PaneKey, Stage } from "./useStage";

type Props = {
  gm: GraphModeState;
  stage: Stage;
  on: boolean;
  onHover: (key: PaneKey | null) => void;
  /** Search picked a concept: fly there and open its card. */
  onFind: (id: string) => void;
  /** The lasso is offered (`quiz_multi_concept` on, quizzes not hidden). */
  lasso: boolean;
  /** "Quiz these together". */
  onQuiz: (ids: string[]) => void;
  /** Leave for the dashboard: plays the way back, then calls `go` to change the page. */
  onExit?: (go: () => void) => void;
};

const FOCUS = "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright";
const TOOL = cn("grid size-8 flex-none cursor-pointer place-items-center rounded-[--spacing(2)] border-0 bg-transparent text-text-dim hover:bg-ink-700/7", FOCUS);
const PRIMARY = cn("h-8 flex-none cursor-pointer rounded-[--spacing(2.25)] border-0 bg-brand-forest px-3.25 text-(length:--gm-fs-label) font-semibold text-white [text-shadow:none] hover:bg-brand-forest-hover", FOCUS);
const OUTLINED = cn("h-8 flex-none cursor-pointer rounded-[--spacing(2.25)] border border-gm-line bg-transparent px-3 text-(length:--gm-fs-label) font-semibold text-text-dim hover:bg-ink-700/5", FOCUS);
const BAR = cn(FOG, "flex items-center whitespace-nowrap rounded-[--spacing(3.5)] animate-gm-pop motion-reduce:animate-none");

const ICONS = {
  search: "M11 4a7 7 0 1 0 0 14a7 7 0 0 0 0-14M20 20l-4-4",
  wand: "M4 20 14 10M15 3v4M13 5h4M19.5 9v3M18 10.5h3M8.5 4.5v2M7.5 5.5h2",
  lasso: "M8.5 15.6C5.2 14.8 3 12.6 3 10c0-3.3 4-6 9-6s9 2.7 9 6-4 6-9 6c-1.2 0-2.4-.2-3.5-.4M8.5 15.6c-1.6.2-2.5 1.2-2.2 2.2.4 1.2 2.3.9 2.4-.4M8.7 17.4C8.5 19 7.4 20.3 6 21",
  panels: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM15 4v16",
  shrink: "M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7",
  grow: "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7",
  minus: "M5 12h14",
  plus: "M5 12h14M12 5v14",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  x: "M6 6l12 12M18 6L6 18",
  chevron: "M9 6l6 6-6 6",
  flag: "M6 21V4h11l-2 4 2 4H6",
} as const;

const Divider = () => <span aria-hidden="true" className="mx-0.75 h-4 w-px flex-none bg-gm-line" />;

/**
 * Leaves for the dashboard with the open concept's card open. `router.back()`
 * reuses the entry we came from rather than stacking another, but only when
 * the dashboard really is behind us AND it is the page this link points at.
 */
function ExitLink({ gm, onExit }: { gm: GraphModeState; onExit: (go: () => void) => void }) {
  const router = useRouter();
  const href = dashboardHref(gm.selectedId);
  const leave = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Let the browser handle new-tab / download / modified clicks.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const origin = readDashboardOrigin();
    // Spent either way: it describes the entry behind *this* visit.
    forgetDashboardOrigin();
    // The dashboard gives focus back to its Graph Mode link (href.ts).
    markExitToDashboard();
    e.preventDefault();
    // The map plays its way back first; the page changes when it says so.
    onExit(() => (origin === href ? router.back() : router.push(href)));
  };
  return (
    <Link href={href} onClick={leave} data-testid="graph-mode-exit" aria-label="Leave Graph Mode" title="Leave Graph Mode" className={TOOL}>
      <Icon name="close" size={14} />
    </Link>
  );
}

/** `?q=` from the dashboard's search box, read once so typing is never overwritten. */
function useHandedOverQuery(): string {
  const [q] = React.useState(() => (typeof window === "undefined" ? "" : new URLSearchParams(window.location.search).get("q") ?? ""));
  return q;
}

function useSlashKey(open: () => void) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (e.key !== "/" || typing) return;
      e.preventDefault();
      open();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
}

/** Concept names, then course codes; names that start with the query first. Six at most. */
function matches(gm: GraphModeState, q: string): MapConcept[] {
  const k = q.trim().toLowerCase();
  if (!k) return [];
  const rank = (c: MapConcept) => {
    const name = c.name.toLowerCase();
    if (name.startsWith(k)) return 0;
    if (name.includes(k)) return 1;
    return gm.courseName(c.courseId).toLowerCase().includes(k) ? 2 : 3;
  };
  return [...gm.model.concepts.values()]
    .map((c) => ({ c, r: rank(c) }))
    .filter((x) => x.r < 3)
    .sort((a, b) => a.r - b.r || a.c.name.localeCompare(b.c.name))
    .slice(0, 6)
    .map((x) => x.c);
}

function Search({ gm, onFind }: { gm: GraphModeState; onFind: (id: string) => void }) {
  const handedOver = useHandedOverQuery();
  const [open, setOpen] = React.useState(!!handedOver);
  const [q, setQ] = React.useState(handedOver);
  const [at, setAt] = React.useState(0);
  const input = React.useRef<HTMLInputElement | null>(null);
  const show = React.useCallback(() => setOpen(true), []);
  useSlashKey(show);
  React.useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);
  const hits = React.useMemo(() => matches(gm, q), [gm, q]);
  const close = () => {
    setOpen(false);
    setQ("");
    setAt(0);
  };
  const pick = (c: MapConcept) => {
    onFind(c.id);
    close();
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") return close();
    if (e.key === "Enter" && hits.length) return pick(hits[Math.min(at, hits.length - 1)]);
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    if (hits.length) setAt((i) => (i + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length);
  };
  if (!open) {
    return (
      <button data-testid="graph-mode-search-open" type="button" aria-label="Find a concept" title="Find a concept (/)" onClick={show} className={TOOL}>
        <PathIcon d={ICONS.search} size={14} width={2.2} />
      </button>
    );
  }
  const k = q.trim();
  return (
    <div className="relative flex h-8 items-center rounded-[--spacing(2)] bg-white/78 pl-2.25 pr-0.5 shadow-[inset_0_0_0_var(--gm-stroke)_var(--brand-forest-bright)] [text-shadow:none]">
      <PathIcon d={ICONS.search} size={14} width={2.2} className="flex-none text-text-muted" />
      <input
        ref={input}
        value={q}
        role="combobox"
        aria-expanded={hits.length > 0}
        aria-controls="graph-mode-search-list"
        aria-label="Find a concept"
        placeholder="Find a concept"
        data-testid="graph-mode-search"
        onChange={(e) => {
          setQ(e.target.value);
          setAt(0);
        }}
        onKeyDown={onKeyDown}
        className="ml-1.5 h-full w-42.5 border-0 bg-transparent text-md text-text outline-none placeholder:text-text-muted"
      />
      <button data-testid="graph-mode-search-close" type="button" aria-label="Close search" onClick={close} className={cn(SMALL_BUTTON, "size-6")}>
        <PathIcon d={ICONS.x} size={11} />
      </button>
      {k && (
        <ul
          id="graph-mode-search-list"
          role="listbox"
          aria-label="Matching concepts"
          className="absolute bottom-[calc(100%+--spacing(2.5))] left-0 m-0 w-75 list-none rounded-[--spacing(3.5)] border border-gm-line bg-gm-glass p-1.5 shadow-(--gm-shadow-menu) backdrop-blur-(--gm-blur) animate-gm-pop [--gm-beat:250ms] [animation-duration:var(--gm-beat)] motion-reduce:animate-none"
        >
          {hits.length === 0 && <li className="px-2 py-1.75 text-sm text-text-muted">No concept matches “{k}”</li>}
          {hits.map((c, i) => (
            <li key={c.id} role="option" aria-selected={i === at}>
              <button data-testid="graph-mode-search-hit" data-node-id={c.id}
                type="button"
                onClick={() => pick(c)}
                onPointerEnter={() => setAt(i)}
                className={cn("flex w-full cursor-pointer items-center gap-2.25 rounded-[--spacing(2)] border-0 bg-transparent px-2 py-1.75 text-left hover:bg-ink-700/5", i === at && "bg-brand-forest-bright/13")}
              >
                <span aria-hidden="true" style={{ background: c.color }} className="size-2 flex-none rounded-full" />
                <span className="min-w-0 flex-1 truncate text-md font-semibold">{c.name}</span>
                <span className="flex-none text-(length:--gm-fs-note) text-text-muted">{gm.courseName(c.courseId)} · {pct(c.p)}%</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ColorSwitch({ gm }: { gm: GraphModeState }) {
  return (
    <div role="group" aria-label="Colour by" className="grid grid-cols-2 rounded-[--spacing(2.25)] bg-ink-700/6 p-0.5">
      {(["course", "mastery"] as const).map((mode) => (
        <button data-testid={`graph-mode-color-${mode}`}
          key={mode}
          type="button"
          aria-pressed={gm.colorMode === mode}
          onClick={() => gm.setColorMode(mode)}
          className={cn("h-7 cursor-pointer rounded-[--spacing(1.75)] border-0 bg-transparent px-2.5 text-sm font-semibold text-text-muted", FOCUS, gm.colorMode === mode && "bg-bg-panel text-text shadow-(--gm-shadow-seg) [text-shadow:none]")}
        >
          {mode === "course" ? "Course" : "Mastery"}
        </button>
      ))}
    </div>
  );
}

function RouteBar({ gm }: { gm: GraphModeState }) {
  if (gm.tool.kind !== "route") return null;
  const r = gm.tool.route;
  const n = r.stops.length;
  return (
    <div data-testid="graph-mode-route-card" className={cn(BAR, "gap-3.5 py-2 pl-3.5 pr-2")}>
      <span className="flex flex-col leading-tight">
        <span className="text-md font-semibold">Route to {r.to.name}</span>
        <span className="text-(length:--gm-fs-note) text-text-muted">{n} {n === 1 ? "stop" : "stops"} · ~{minutesLabel(r.total)}</span>
      </span>
      <ol className="m-0 flex list-none items-center gap-1.5 p-0">
        {r.stops.map((c, i) => (
          <li key={c.id} className="flex items-center gap-1.5">
            {i > 0 && <PathIcon d={ICONS.chevron} size={10} className="text-text-muted" />}
            <span aria-hidden="true" className="grid size-4.25 flex-none place-items-center rounded-full bg-brand-forest text-2xs font-bold text-white [text-shadow:none]">
              {i === n - 1 ? <PathIcon d={ICONS.flag} size={9} width={2.6} /> : i + 1}
            </span>
            <span className="text-sm text-text-dim">{c.name.length > 20 ? `${c.name.slice(0, 19)}…` : c.name}</span>
            <span className="text-xs text-text-muted">{minutesLabel(r.minutes[i])}</span>
          </li>
        ))}
      </ol>
      <button data-testid="graph-mode-route-clear" type="button" onClick={gm.endTools} className={OUTLINED}>Clear the route</button>
    </div>
  );
}

function WhatIfBar({ gm }: { gm: GraphModeState }) {
  const w = gm.whatIf;
  if (!w) return null;
  const opens = w.opens.length;
  return (
    <div data-testid="graph-mode-whatif-card" className={cn(BAR, "gap-3 py-1.75 pl-3.5 pr-1.75")}>
      <PathIcon d={ICONS.wand} size={16} width={2.2} className="flex-none text-positive" />
      {w.picked.length === 0 ? (
        <span className="text-md font-semibold">Pretend. Nothing is saved.</span>
      ) : (
        <span className="flex flex-col gap-0.5 leading-tight">
          <span className="flex items-center gap-1.5 text-sm">
            <span className="font-semibold">If you mastered</span>
            {w.picked.map((c) => (
              <button data-testid="graph-mode-whatif-take-back" data-node-id={c.id}
                key={c.id}
                type="button"
                title="Take it back"
                aria-label={`Take back ${c.name}`}
                onClick={() => void gm.togglePretend(c.id)}
                className={cn("flex h-5.5 cursor-pointer items-center gap-1.5 rounded-full border border-gm-line bg-white/70 pl-2 pr-1.5 text-(length:--gm-fs-note) font-semibold [text-shadow:none] hover:bg-white", FOCUS)}
              >
                <span aria-hidden="true" style={{ background: c.color }} className="size-1.5 rounded-full" />
                {c.name.length > 20 ? `${c.name.slice(0, 19)}…` : c.name}
                <PathIcon d={ICONS.x} size={9} width={2.6} className="text-text-muted" />
              </button>
            ))}
          </span>
          <span className="text-(length:--gm-fs-note) text-text-muted">
            {opens ? <b className="font-bold text-info">Opens {opens} {opens === 1 ? "concept" : "concepts"}</b> : "Opens nothing new yet"}
            {w.courses.map((c) => ` · ${gm.courseName(c.courseId)} ${pct(c.from)}% → ${pct(c.to)}%`).join("")}
          </span>
        </span>
      )}
      {w.picked.length > 0 && <button data-testid="graph-mode-whatif-plan" type="button" onClick={() => void gm.planThese()} className={PRIMARY}>Plan these</button>}
      <button data-testid="graph-mode-whatif-done" type="button" onClick={gm.endTools} className={OUTLINED}>Done</button>
    </div>
  );
}

function LassoBar({ gm, onQuiz }: { gm: GraphModeState; onQuiz: (ids: string[]) => void }) {
  const ids = gm.circled;
  if (!ids || ids.length < LASSO_MIN || ids.length > LASSO_MAX) return null;
  return (
    <div data-testid="graph-mode-lasso-card" className={cn(BAR, "gap-2.5 py-1.25 pl-3.5 pr-1.25")}>
      <span className="text-md font-semibold">{ids.length} circled</span>
      <button data-testid="graph-mode-lasso-quiz" type="button" onClick={() => onQuiz(ids)} className={PRIMARY}>Quiz these together</button>
      <button data-testid="graph-mode-lasso-clear" type="button" aria-label="Clear the circle" title="Clear the circle" onClick={() => gm.setCircled(null)} className={SMALL_BUTTON}>
        <PathIcon d={ICONS.x} />
      </button>
    </div>
  );
}

export function Toast({ text }: { text: string | null }) {
  return (
    <div role="status" aria-live="polite" className="pointer-events-none absolute left-1/2 top-5.5 z-10 -translate-x-1/2">
      {text && (
        <div data-testid="graph-mode-toast" className="flex items-center gap-2.25 whitespace-nowrap rounded-full bg-sap-800 px-4 py-2.25 text-md font-medium text-sap-50 shadow-(--gm-shadow-toast)">
          <span aria-hidden="true" className="size-1.75 rounded-full bg-sap-300" />
          {text}
        </div>
      )}
    </div>
  );
}

const exitNow = (go: () => void) => go();

/**
 * The zoom the camera is going to, as a percentage. Written on a frame from
 * the live camera, so a wheel turn renders nothing; not a live region, so a
 * screen reader is not told every tick.
 */
function ZoomReadout({ stage }: { stage: Stage }) {
  const ref = React.useRef<HTMLSpanElement | null>(null);
  const { onFrame, getLive } = stage;
  React.useLayoutEffect(() => {
    let was = "";
    const write = (s: number) => {
      const text = String(Math.round(s * 100));
      if (text === was || !ref.current) return;
      was = text;
      ref.current.textContent = text;
    };
    write(getLive().cam.s);
    return onFrame((live) => write(live.cam.s));
  }, [onFrame, getLive]);
  return (
    <span data-testid="graph-mode-zoom" className="min-w-9.5 text-center text-(length:--gm-fs-note) font-semibold tabular-nums text-text-muted">
      <span className="sr-only">Zoom </span>
      <span ref={ref} />%
    </span>
  );
}

export function GraphModeToolbar({ gm, stage, on, onHover, onFind, lasso, onQuiz, onExit = exitNow }: Props) {
  const { fit } = stage;
  const { setFocusCourse } = gm;
  // The whole map again: every course back at full strength.
  const fitAll = () => {
    setFocusCourse(null);
    fit();
  };
  const bar = gm.tool.kind === "route" || gm.whatIf || (gm.circled && gm.circled.length);
  return (
    <Corner at="bottom-centre">
      {bar && (
        <div className="absolute bottom-18.5 left-0 flex w-full justify-center">
          <Pane pane="bar" side="bottom" depth={0.6} on={on} onHover={onHover}>
            <RouteBar gm={gm} />
            <WhatIfBar gm={gm} />
            <LassoBar gm={gm} onQuiz={onQuiz} />
          </Pane>
        </div>
      )}
      <div className="absolute bottom-4.5 left-0 flex w-full justify-center">
        <Pane pane="bar" side="bottom" depth={0.55} delay={0.25} on={on} onHover={onHover} role="toolbar" aria-label="Map tools" data-testid="graph-mode-toolbar" className={cn(FOG, "flex items-center gap-0.5 rounded-[--spacing(3.25)] p-1 text-text-dim")}>
          <ExitLink gm={gm} onExit={onExit} />
          <Search gm={gm} onFind={onFind} />
          <button data-testid="graph-mode-whatif"
            type="button"
            aria-label="What if"
            aria-pressed={gm.whatIfOn}
            title="What if I mastered… (click concepts to pretend)"
            onClick={() => (gm.whatIfOn ? gm.endTools() : void gm.startWhatIf())}
            className={cn(TOOL, gm.whatIfOn && "bg-positive/18 text-gm-wand hover:bg-positive/18")}
          >
            <PathIcon d={ICONS.wand} size={15} width={2.1} />
          </button>
          {lasso && (
            <button data-testid="graph-mode-lasso-toggle"
              type="button"
              aria-label="Circle to quiz"
              aria-pressed={gm.lassoOn}
              title="Circle concepts to quiz them together"
              onClick={gm.toggleLasso}
              className={cn(TOOL, gm.lassoOn && "bg-brand-forest-bright/18 text-brand-forest hover:bg-brand-forest-bright/18")}
            >
              <PathIcon d={ICONS.lasso} size={15} width={2.1} />
            </button>
          )}
          <button data-testid="graph-mode-panels-toggle"
            type="button"
            aria-label={gm.panelsShown ? "Hide panels" : "Show panels"}
            aria-pressed={!gm.panelsShown}
            title={gm.panelsShown ? "Hide panels" : "Show panels"}
            onClick={() => gm.setPanelsShown(!gm.panelsShown)}
            className={cn(TOOL, !gm.panelsShown && "bg-brand-forest-bright/16 hover:bg-brand-forest-bright/16")}
          >
            <PathIcon d={ICONS.panels} size={15} width={2.1} />
          </button>
          <button data-testid="graph-mode-fold-all"
            type="button"
            aria-label={gm.allFolded ? "Open all panels" : "Compress all panels"}
            aria-pressed={gm.allFolded}
            title={gm.allFolded ? "Open all panels" : "Compress all panels"}
            onClick={gm.foldAll}
            className={cn(TOOL, gm.allFolded && "bg-brand-forest-bright/16 hover:bg-brand-forest-bright/16")}
          >
            <PathIcon d={gm.allFolded ? ICONS.grow : ICONS.shrink} size={14} width={2.2} />
          </button>
          <Divider />
          <button data-testid="graph-mode-zoom-out" type="button" aria-label="Zoom out" title="Zoom out" onClick={() => stage.zoomBy(1 / 1.2)} className={TOOL}>
            <PathIcon d={ICONS.minus} size={14} width={2.2} />
          </button>
          <ZoomReadout stage={stage} />
          <button data-testid="graph-mode-zoom-in" type="button" aria-label="Zoom in" title="Zoom in" onClick={() => stage.zoomBy(1.2)} className={TOOL}>
            <PathIcon d={ICONS.plus} size={14} width={2.2} />
          </button>
          <button data-testid="graph-mode-fit" type="button" aria-label="See the whole map" title="See the whole map" onClick={fitAll} className={TOOL}>
            <PathIcon d={ICONS.fit} size={14} width={2.2} />
          </button>
          <Divider />
          <ColorSwitch gm={gm} />
        </Pane>
      </div>
    </Corner>
  );
}
