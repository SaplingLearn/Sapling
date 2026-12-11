"use client";

/**
 * The Map panel, bottom left (build spec U12): a thumbnail of the whole map
 * with a rectangle for the part on screen (click a spot to go there), and
 * the Key: every status with its count, which filters the map to one.
 */
import React from "react";
import { cn } from "@/lib/cn";
import type { GraphNode } from "@/lib/data";
import { MASTERY_PALETTE, type MasteryTier } from "@/lib/graph/nodeStyle";
import { tierWord } from "@/lib/levels";
import { toWorld } from "@/lib/graphMode/camera";
import type { Look } from "@/lib/graphMode/look";
import { KEY_ORDER, STAGES, type Stage as Status } from "@/lib/graphMode/status";
import { Corner, FOG, FoldButton, HEADING, MINI, Pane } from "./Cockpit";
import { MINIMAP } from "./layout";
import { StatusTile } from "./StatusTile";
import type { GraphModeState } from "./useGraphMode";
import type { PaneKey, Stage } from "./useStage";

type Props = {
  gm: GraphModeState;
  stage: Stage;
  nodes: GraphNode[];
  looks: Look[];
  on: boolean;
  onHover: (key: PaneKey | null) => void;
};

/** The thumbnail: every node as a dot, and the part of the map on screen. */
function MiniMap({ gm, stage, looks }: Pick<Props, "gm" | "stage" | "looks">) {
  const b = gm.placed.bounds;
  const k = MINIMAP.w / b.w;
  const viewRef = React.useRef<HTMLSpanElement | null>(null);
  const mastery = gm.colorMode === "mastery";
  const { onFrame, fly } = stage;
  React.useEffect(() => {
    // What was last written: a still frame writes nothing.
    const was: Record<string, string> = {};
    const put = (el: HTMLElement, key: "left" | "top" | "width" | "height", value: string) => {
      if (was[key] === value) return;
      was[key] = value;
      el.style[key] = value;
    };
    return onFrame((live) => {
      const el = viewRef.current;
      if (!el) return;
      const a = toWorld({ x: -live.off.x, y: -live.off.y }, live.view);
      const z = toWorld({ x: 1440 + live.off.x, y: 900 + live.off.y }, live.view);
      const x0 = Math.max(0, (a.x - b.x0) * k);
      const y0 = Math.max(0, (a.y - b.y0) * k);
      const x1 = Math.min(MINIMAP.w, (z.x - b.x0) * k);
      const y1 = Math.min(MINIMAP.h, (z.y - b.y0) * k);
      put(el, "left", `${x0.toFixed(1)}px`);
      put(el, "top", `${y0.toFixed(1)}px`);
      put(el, "width", `${Math.max(6, x1 - x0).toFixed(1)}px`);
      put(el, "height", `${Math.max(6, y1 - y0).toFixed(1)}px`);
    });
  }, [onFrame, b, k]);
  const go = (e: React.MouseEvent<HTMLButtonElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    // A keyboard click has no position: go to the middle.
    const fx = e.detail ? (e.clientX - box.left) / box.width : 0.5;
    const fy = e.detail ? (e.clientY - box.top) / box.height : 0.5;
    fly(b.x0 + fx * b.w, b.y0 + fy * b.h);
  };
  return (
    <button
      type="button"
      aria-label="Map overview. Click a spot to go there."
      data-testid="graph-mode-minimap"
      onClick={go}
      style={{ width: MINIMAP.w, height: MINIMAP.h }}
      className="relative mt-1.75 block cursor-pointer overflow-hidden rounded-md border-0 bg-ink-700/[.045] p-0 shadow-(--gm-shadow-well) focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright"
    >
      {looks.map((l) => {
        const d = l.hub ? 7 : 3 + (gm.model.concepts.get(l.id)?.p ?? 0) * 2;
        return (
          <span
            key={l.id}
            aria-hidden="true"
            style={{
              left: (l.x - b.x0) * k,
              top: (l.y - b.y0) * k,
              width: d,
              height: d,
              margin: `${-d / 2}px 0 0 ${-d / 2}px`,
              background: l.fill,
              opacity: l.hub ? 1 : (mastery ? 1 : l.fillOpacity) * (l.vis > 0.5 ? 1 : 0.35),
            }}
            className="absolute rounded-full"
          />
        );
      })}
      {looks.filter((l) => l.hub).map((l) => (
        <span
          key={l.id}
          aria-hidden="true"
          style={{ left: (l.x - b.x0) * k, top: (l.y - b.y0) * k, color: l.fill }}
          className="absolute -translate-x-1/2 translate-y-1.5 whitespace-nowrap text-(length:--gm-fs-mini) font-bold"
        >
          {l.label}
        </span>
      ))}
      <span ref={viewRef} aria-hidden="true" className="absolute rounded-xs border-(length:--gm-stroke) border-brand-forest-bright bg-brand-forest-bright/8" />
    </button>
  );
}

const TIERS: MasteryTier[] = ["mastered", "learning", "struggling", "unexplored"];

/** What the dots' colours mean: the courses, or the mastery tiers when the
 *  map is coloured by mastery (the dashboard's own palette and names). */
function Legend({ gm, nodes }: { gm: GraphModeState; nodes: GraphNode[] }) {
  const items = gm.colorMode === "mastery"
    ? TIERS.map((t) => ({ key: t, color: MASTERY_PALETTE[t] as string, label: tierWord(t, true) }))
    : nodes.filter((n) => n.is_subject_root).map((n) => ({ key: n.id, color: n.color, label: gm.courseName(n.course_id || n.id) }));
  return (
    <div data-testid="graph-mode-legend" className="mt-2 flex flex-wrap gap-x-2.75 gap-y-1">
      {items.map((it) => (
        <span key={it.key} className="flex items-center gap-1.25 text-xs text-text-dim">
          <span aria-hidden="true" style={{ background: it.color }} className="size-1.75 rounded-full" />
          {it.label}
        </span>
      ))}
    </div>
  );
}

function Key({ gm }: { gm: GraphModeState }) {
  const counts = React.useMemo(() => {
    const out = new Map<Status, number>();
    for (const st of gm.stages.values()) out.set(st, (out.get(st) ?? 0) + 1);
    return out;
  }, [gm.stages]);
  const picked = gm.tool.kind === "key" ? gm.tool.stage : null;
  return (
    <div role="region" aria-label="Key">
      {/* One status a line (owner, 2026-12-07): the ladder's words are too long for the prototype's two columns. */}
      <div className="mt-1.75 grid w-54 grid-cols-1 gap-0.5">
        {KEY_ORDER.map((st) => {
          const n = counts.get(st) ?? 0;
          return (
            <button data-testid={`graph-mode-key-${st}`}
              key={st}
              type="button"
              aria-pressed={picked === st}
              disabled={!n}
              onClick={() => gm.pickKey(st)}
              onPointerEnter={() => n && gm.setKeyHover(st)}
              onPointerLeave={() => gm.setKeyHover(null)}
              className={cn(
                "flex h-7 cursor-pointer items-center gap-1.5 rounded-[--spacing(2)] border-0 bg-transparent pl-1 pr-1.75 text-left hover:bg-ink-700/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright disabled:cursor-default disabled:text-ink-400 disabled:hover:bg-transparent",
                picked === st && "bg-brand-forest-bright/14 shadow-[inset_0_0_0_var(--gm-stroke)_color-mix(in_srgb,var(--brand-forest-bright)_55%,transparent)]",
              )}
            >
              <StatusTile stage={st} size={20} className="flex-none" />
              <span className="min-w-0 flex-1 whitespace-nowrap text-sm font-semibold">{STAGES[st].name}</span>
              <span className={cn("text-(length:--gm-fs-note) tabular-nums", n ? "text-text-muted" : "text-ink-400")}>{n}</span>
            </button>
          );
        })}
      </div>
      <p className="mx-0.5 mb-0 mt-2 text-xs leading-[1.4] text-text-dim">
        {picked ? `Showing ${STAGES[picked].name} only. Click it again to see all.` : "Click one to find them all on the map. The top four show on the map."}
      </p>
    </div>
  );
}

const TAB = "h-5.5 cursor-pointer rounded-sm border-0 bg-transparent px-2.25 text-xs font-bold uppercase tracking-[.07em] text-text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright aria-selected:bg-white/90 aria-selected:shadow-(--gm-shadow-tab)";

export function MapPanel({ gm, stage, nodes, looks, on, onHover }: Props) {
  if (gm.fold.map) {
    return (
      <Corner at="bottom-left">
        <Pane pane="map" side="left" depth={0.75} delay={0.15} on={on} onHover={onHover} role="group" aria-label="Map, compressed" className={cn(FOG, MINI, "bottom-5 left-5")}>
          <span className={HEADING}>Map</span>
          <FoldButton folded name="Map" onClick={() => gm.toggleFold("map")} />
        </Pane>
      </Corner>
    );
  }
  const tab = gm.mapTab;
  return (
    <Corner at="bottom-left">
      <Pane as="section" pane="map" side="left" depth={0.75} delay={0.15} on={on} onHover={onHover} aria-label="Map" data-testid="graph-mode-map-panel" className={cn(FOG, "absolute bottom-5 left-5 w-64 p-2.5")}>
        <div className="flex items-center justify-between">
          <div role="tablist" aria-label="Map or key" className="flex gap-0.5 rounded-[--spacing(2)] bg-ink-700/6 p-0.5">
            {(["map", "key"] as const).map((t) => (
              <button data-testid={`graph-mode-map-tab-${t}`} key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => gm.setMapTab(t)} className={TAB}>
                {t === "map" ? "Map" : "Key"}
              </button>
            ))}
          </div>
          <FoldButton folded={false} name="Map" onClick={() => gm.toggleFold("map")} />
        </div>
        {tab === "map" ? (
          <>
            <MiniMap gm={gm} stage={stage} looks={looks} />
            <Legend gm={gm} nodes={nodes} />
          </>
        ) : (
          <Key gm={gm} />
        )}
      </Pane>
    </Corner>
  );
}
