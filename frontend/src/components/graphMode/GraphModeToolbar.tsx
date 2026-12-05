"use client";

/**
 * The bar along the bottom of Graph Mode: leave, find a concept (`/`), the
 * What-if wand, zoom and fit. The route and what-if cards sit just above it
 * while one of those tools is on.
 */
import React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/Icon";
import { minutesLabel } from "@/lib/graphMode/model";
import type { Concept } from "@/lib/graphMode/model";
import { dashboardHref, forgetDashboardOrigin, readDashboardOrigin } from "@/lib/graphMode/href";
import { PANEL } from "./GraphModePanels";
import type { GraphModeState } from "./useGraphMode";

const TOOL = "grid size-8 place-items-center rounded-md text-text-dim hover:bg-bg-subtle hover:text-text focus-visible:outline-2 focus-visible:outline-accent";
const WAND = "M15 4V2M15 16v-2M8 9h2M20 9h2M17.8 11.8 19 13M17.8 6.2 19 5M12.2 6.2 11 5M3 21l9-9";

function useSlashKey(ref: React.RefObject<HTMLInputElement | null>) {
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));
      if (e.key === "/" && !typing) {
        e.preventDefault();
        ref.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ref]);
}

/**
 * Leaves for the dashboard with this concept's card open. `router.back()`
 * reuses the entry we came from rather than stacking another — but only when
 * the dashboard really is behind us AND it is the page this link points at.
 * A deep link (a quiz returning to `/dashboard/graph?node=`) has no dashboard
 * behind it, and a student who has since picked a different concept needs the
 * new URL, not the old one.
 */
function ExitLink({ gm }: { gm: GraphModeState }) {
  const router = useRouter();
  const href = dashboardHref(gm.selectedId);
  const leave = (e: React.MouseEvent<HTMLAnchorElement>) => {
    // Let the browser handle new-tab / download / modified clicks.
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    const origin = readDashboardOrigin();
    // Spent either way: it describes the entry behind *this* visit, and a
    // later deep link into Graph Mode must not go back on its strength.
    forgetDashboardOrigin();
    if (origin !== href) return;
    e.preventDefault();
    router.back();
  };
  return (
    <Link
      href={href}
      onClick={leave}
      data-testid="graph-mode-exit"
      className={cn(TOOL, "flex w-auto gap-1 px-2 text-sm font-medium")}
      aria-label="Leave Graph Mode"
    >
      <Icon name="close" size={14} />
      <span>Exit</span>
    </Link>
  );
}

/** `?q=` from the dashboard's search box, read once so typing is never
 *  overwritten by a re-render. */
function useHandedOverQuery(): string {
  const [q, setQ] = React.useState("");
  React.useEffect(() => {
    setQ(new URLSearchParams(window.location.search).get("q") ?? "");
  }, []);
  return q;
}

function Search({ gm, onFind }: { gm: GraphModeState; onFind: (id: string) => void }) {
  const ref = React.useRef<HTMLInputElement | null>(null);
  const [q, setQ] = React.useState("");
  const handedOver = useHandedOverQuery();
  React.useEffect(() => {
    if (handedOver) setQ(handedOver);
  }, [handedOver]);
  useSlashKey(ref);
  const hits: Concept[] = React.useMemo(() => {
    const k = q.trim().toLowerCase();
    if (!k) return [];
    return [...gm.model.concepts.values()]
      .filter((c) => c.name.toLowerCase().includes(k))
      .sort((a, b) => Number(!a.name.toLowerCase().startsWith(k)) - Number(!b.name.toLowerCase().startsWith(k)) || a.name.localeCompare(b.name))
      .slice(0, 6);
  }, [q, gm.model]);
  const pick = (c: Concept) => {
    onFind(c.id);
    setQ("");
    ref.current?.blur();
  };
  return (
    <div className="relative">
      <label className="flex h-8 w-52 items-center gap-1.5 rounded-md border border-border bg-bg px-2 text-text-muted focus-within:border-sap-300">
        <Icon name="search" size={14} />
        <input
          ref={ref}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && hits[0]) pick(hits[0]);
            if (e.key === "Escape") setQ("");
          }}
          placeholder="Find a concept"
          aria-label="Find a concept"
          data-testid="graph-mode-search"
          className="min-w-0 flex-1 bg-transparent text-md text-text outline-none placeholder:text-text-muted"
        />
        <kbd className="rounded-xs border border-border px-1 text-2xs">/</kbd>
      </label>
      {hits.length > 0 && (
        <ul role="listbox" aria-label="Matching concepts" className={cn(PANEL, "bottom-10 left-0 w-64 p-1")}>
          {hits.map((c) => (
            <li key={c.id} role="option" aria-selected={false}>
              <button type="button" onClick={() => pick(c)} className="flex w-full items-baseline gap-2 rounded-sm px-2 py-1.5 text-left text-md hover:bg-bg-subtle">
                <span className="truncate text-text">{c.name}</span>
                <span className="ml-auto shrink-0 text-xs text-text-muted">{gm.courseName(c.courseId)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ToolCard({ gm }: { gm: GraphModeState }) {
  const card = cn(PANEL, "bottom-full left-1/2 mb-2 flex -translate-x-1/2 items-center gap-3 whitespace-nowrap px-3 py-2 text-sm");
  if (gm.tool.kind === "route") {
    const r = gm.tool.route;
    return (
      <div className={card} data-testid="graph-mode-route-card">
        <span className="font-semibold text-info">Route to {r.to.name}</span>
        <span className="text-text-muted">{r.stops.length} stop{r.stops.length > 1 ? "s" : ""} · about {minutesLabel(r.total)}</span>
        <button type="button" className="font-medium text-text-dim underline-offset-2 hover:underline" onClick={() => gm.act({ kind: "clear" })}>Clear</button>
      </div>
    );
  }
  if (gm.wi) {
    return (
      <div className={card} data-testid="graph-mode-whatif-card">
        <span className="font-semibold text-positive">What if</span>
        <span className="text-text-muted">
          {gm.wi.picked.length ? `${gm.wi.picked.length} pretended · ${gm.wi.opens.length} would open` : "Click any concept to pretend you've mastered it"}
        </span>
        <button type="button" className="font-medium text-text-dim underline-offset-2 hover:underline" onClick={() => gm.act({ kind: "endWhatIf" })}>Done</button>
      </div>
    );
  }
  return null;
}

type Props = {
  gm: GraphModeState;
  scale: number;
  onZoom: (f: number) => void;
  onFit: () => void;
  onFind: (id: string) => void;
};

export function GraphModeToolbar({ gm, scale, onZoom, onFit, onFind }: Props) {
  return (
    <div role="toolbar" aria-label="Map tools" className={cn(PANEL, "bottom-5 left-1/2 flex -translate-x-1/2 items-center gap-1 p-1.5")}>
      <ToolCard gm={gm} />
      <ExitLink gm={gm} />
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
      <Search gm={gm} onFind={onFind} />
      <button
        type="button"
        aria-pressed={gm.whatIfOn}
        aria-label="What if"
        title="What if I mastered…"
        onClick={() => (gm.whatIfOn ? gm.act({ kind: "endWhatIf" }) : gm.startWhatIf())}
        className={cn(TOOL, gm.whatIfOn && "bg-positive text-ink-0 hover:bg-positive hover:text-ink-0")}
      >
        <svg aria-hidden="true" width={16} height={16} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round">
          <path d={WAND} />
        </svg>
      </button>
      <span aria-hidden="true" className="mx-1 h-5 w-px bg-border" />
      <button type="button" aria-label="Zoom out" onClick={() => onZoom(1 / 1.25)} className={TOOL}>−</button>
      <span className="w-10 text-center text-xs tabular-nums text-text-muted">{Math.round(scale * 100)}%</span>
      <button type="button" aria-label="Zoom in" onClick={() => onZoom(1.25)} className={TOOL}>+</button>
      <button type="button" aria-label="Show the whole map" title="Whole map" onClick={onFit} className={TOOL}>
        <svg aria-hidden="true" width={15} height={15} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
        </svg>
      </button>
    </div>
  );
}
