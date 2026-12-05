"use client";

/**
 * Graph Mode's map: one SVG, panned by dragging the background and zoomed
 * with the wheel. The world (links, routes, nodes, labels) is drawn in plan
 * units under the view transform; the status tiles and route pins are drawn
 * in screen pixels on top, so they stay the same size at every zoom and sit
 * on the rim of their concept, never over it.
 */
import React from "react";
import { TIER_OPACITY, masteryFillFor, tierFor, truncateLabel } from "@/lib/graph/nodeStyle";
import { useGraphColorMode } from "@/lib/graph/colorMode";
import { isOnMap } from "@/lib/graphMode/status";
import type { Concept } from "@/lib/graphMode/model";
import type { GraphNode } from "@/lib/data";
import { tileOffset, zoomAt, type Pt, type View } from "./layout";
import { TileGlyph } from "./StatusTile";
import type { GraphModeState } from "./useGraphMode";

type Props = {
  gm: GraphModeState;
  nodes: GraphNode[];
  view: View;
  setView: React.Dispatch<React.SetStateAction<View>>;
  width: number;
  height: number;
  /** Off while the real map is still loading: the preview draws the shape of
   *  the graph, never a status it cannot yet stand behind. */
  showTiles?: boolean;
};

/** Labels fade in from this zoom; focused and hovered concepts are always named. */
const LABEL_FROM = 0.6;

function useWheelZoom(ref: React.RefObject<SVGSVGElement | null>, setView: Props["setView"]) {
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const box = el.getBoundingClientRect();
      setView((v) => zoomAt(v, Math.exp(-e.deltaY * 0.0015), { x: e.clientX - box.left, y: e.clientY - box.top }));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [ref, setView]);
}

function usePan(setView: Props["setView"], onTap: () => void) {
  const drag = React.useRef<{ x: number; y: number; moved: boolean } | null>(null);
  return {
    onPointerDown: (e: React.PointerEvent<SVGSVGElement>) => {
      if ((e.target as Element).closest("[data-gm-node]")) return;
      drag.current = { x: e.clientX, y: e.clientY, moved: false };
      e.currentTarget.setPointerCapture?.(e.pointerId);
    },
    onPointerMove: (e: React.PointerEvent<SVGSVGElement>) => {
      const d = drag.current;
      if (!d) return;
      const dx = e.clientX - d.x;
      const dy = e.clientY - d.y;
      if (!d.moved && Math.hypot(dx, dy) < 4) return;
      d.moved = true;
      d.x = e.clientX;
      d.y = e.clientY;
      setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
    },
    onPointerUp: () => {
      if (drag.current && !drag.current.moved) onTap();
      drag.current = null;
    },
  };
}

function Links({ gm, view }: { gm: GraphModeState; view: View }) {
  const { placed, hoverId, focus, model } = gm;
  const hov = hoverId ? model.concepts.get(hoverId) : null;
  return (
    <g fill="none" strokeLinecap="round">
      {placed.links.map((e) => {
        const a = placed.pos.get(e.source);
        const b = placed.pos.get(e.target);
        if (!a || !b) return null;
        const needs = hov && e.target === hov.id && hov.pre.includes(e.source);
        const leads = hov && e.source === hov.id && hov.post.includes(e.target);
        const dim = focus && !(focus.has(e.source) && focus.has(e.target));
        const stroke = needs ? "var(--warn)" : leads ? "var(--info)" : "var(--ink-300)";
        return (
          <line
            key={`${e.source}>${e.target}>${e.relationship_type ?? ""}`}
            x1={a.x} y1={a.y} x2={b.x} y2={b.y}
            stroke={stroke}
            strokeOpacity={needs || leads ? 0.95 : dim ? 0.12 : 0.55}
            strokeWidth={(needs || leads ? 2.2 : 1.2) / Math.max(view.s, 0.6)}
          />
        );
      })}
    </g>
  );
}

function RouteRoad({ gm, view }: { gm: GraphModeState; view: View }) {
  if (gm.tool.kind !== "route") return null;
  const { route } = gm.tool;
  const pts = [route.from, ...route.stops].filter((c): c is Concept => !!c).map((c) => gm.placed.pos.get(c.id)).filter((p): p is Pt => !!p);
  if (pts.length < 2) return null;
  const d = pts.map((p) => `${p.x},${p.y}`).join(" ");
  return (
    <g fill="none" strokeLinecap="round" strokeLinejoin="round">
      <polyline points={d} stroke="var(--bg-panel)" strokeWidth={11 / view.s} />
      <polyline points={d} stroke="var(--info)" strokeWidth={5 / view.s} />
    </g>
  );
}

function WhatIfFlow({ gm, view }: { gm: GraphModeState; view: View }) {
  if (!gm.wi) return null;
  return (
    <g fill="none" stroke="var(--positive)" strokeWidth={2.4 / view.s} strokeDasharray={`${6 / view.s} ${5 / view.s}`} strokeLinecap="round">
      {gm.wi.opens.flatMap((o) => o.pre.map((id) => {
        const a = gm.placed.pos.get(id);
        const b = gm.placed.pos.get(o.id);
        return a && b ? <line key={`${id}>${o.id}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null;
      }))}
    </g>
  );
}

function BridgeArc({ gm, view }: { gm: GraphModeState; view: View }) {
  const b = gm.bridgeHover;
  const a = b && gm.placed.pos.get(b.strong.id);
  const z = b && gm.placed.pos.get(b.weak.id);
  if (!a || !z) return null;
  const mx = (a.x + z.x) / 2;
  const my = (a.y + z.y) / 2;
  const len = Math.hypot(z.x - a.x, z.y - a.y) || 1;
  const c = { x: mx + ((z.y - a.y) / len) * len * 0.25, y: my - ((z.x - a.x) / len) * len * 0.25 };
  const d = `M${a.x},${a.y} Q${c.x},${c.y} ${z.x},${z.y}`;
  return (
    <g fill="none" strokeLinecap="round">
      <path d={d} stroke="var(--bg-panel)" strokeWidth={8 / view.s} />
      <path d={d} stroke="var(--info)" strokeWidth={3 / view.s} strokeDasharray={`${8 / view.s} ${6 / view.s}`} />
    </g>
  );
}

type Mark = { root: boolean; dim: boolean; picked: boolean; ring: boolean; near: string | null; named: boolean };

/** How one node is drawn this frame, from the hover, focus and what-if state. */
function markFor(gm: GraphModeState, n: GraphNode, view: View): Mark {
  const hov = gm.hoverId ? gm.model.concepts.get(gm.hoverId) : null;
  const root = !!n.is_subject_root;
  const picked = !!gm.wi?.picked.some((c) => c.id === n.id);
  const ring = n.id === gm.selectedId || n.id === gm.hoverId || picked;
  let near: string | null = null;
  if (hov?.pre.includes(n.id)) near = "var(--warn)";
  else if (hov?.post.includes(n.id)) near = "var(--info)";
  const inFocus = gm.focus?.has(n.id) ?? false;
  return {
    root, picked, ring, near,
    dim: !root && !!gm.focus && !inFocus,
    named: root || ring || !!near || inFocus || view.s >= LABEL_FROM,
  };
}

function NodeMark({ gm, n, p, r, view, mastery }: { gm: GraphModeState; n: GraphNode; p: Pt; r: number; view: View; mastery: boolean }) {
  const m = markFor(gm, n, view);
  const fs = (m.root ? 14 : 12) / view.s;
  const edge = (m.ring || m.near ? 2.5 : 1.25) / Math.max(view.s, 0.6);
  // The dashboard's two colour modes, read from the same stored key: `course`
  // carries the tier in the opacity, `mastery` carries it in the hue and so
  // draws every mark opaque. A course root keeps its own colour either way
  // (masteryFillFor), so the courses stay recognisable.
  const fill = m.picked ? "var(--positive)" : mastery ? masteryFillFor(n) : n.color;
  const fillOpacity = m.root || mastery ? 1 : m.picked ? 0.9 : TIER_OPACITY[tierFor(n.mastery_score)];
  return (
    <g
      data-gm-node=""
      data-testid="graph-node"
      data-node-id={n.id}
      role={m.root ? undefined : "button"}
      aria-label={m.root ? undefined : `${n.name}, ${Math.round(n.mastery_score * 100)}%`}
      className={m.root ? undefined : "cursor-pointer"}
      opacity={m.dim ? 0.18 : 1}
      onPointerEnter={() => !m.root && gm.setHoverId(n.id)}
      onPointerLeave={() => gm.setHoverId(null)}
      onClick={() => !m.root && gm.selectConcept(n.id)}
    >
      <circle
        data-testid="graph-node-circle"
        cx={p.x} cy={p.y} r={r}
        fill={fill}
        fillOpacity={fillOpacity}
        stroke={m.near ?? (m.ring ? "var(--text)" : "var(--ink-0)")}
        strokeWidth={edge}
      />
      {m.named && (
        <text
          x={p.x} y={p.y + r + fs * 1.15}
          textAnchor="middle"
          fontSize={fs}
          fontWeight={m.root ? 700 : 500}
          fill="var(--text)"
          stroke="var(--bg)"
          strokeWidth={3 / view.s}
          paintOrder="stroke"
          className="pointer-events-none font-sans"
        >
          {truncateLabel(n.name, m.root ? 28 : 22)}
        </text>
      )}
    </g>
  );
}

function Nodes({ gm, nodes, view, mastery }: { gm: GraphModeState; nodes: GraphNode[]; view: View; mastery: boolean }) {
  return (
    <g>
      {nodes.map((n) => {
        const p = gm.placed.pos.get(n.id);
        return p ? <NodeMark key={n.id} gm={gm} n={n} p={p} r={gm.placed.radius.get(n.id) ?? 10} view={view} mastery={mastery} /> : null;
      })}
    </g>
  );
}

/** Status tiles and route pins, in screen pixels. */
function Overlay({ gm, view }: { gm: GraphModeState; view: View }) {
  const { placed, stages, focus, tool } = gm;
  const filter = tool.kind === "key" ? tool.stage : null;
  const toScreen = (p: Pt) => ({ x: view.x + p.x * view.s, y: view.y + p.y * view.s });
  const stops = tool.kind === "route" ? tool.route.stops : [];
  return (
    <g className="pointer-events-none">
      {[...stages].map(([id, stage]) => {
        if (!isOnMap(stage) || (filter && stage !== filter) || (focus && !focus.has(id))) return null;
        const p = placed.pos.get(id);
        if (!p) return null;
        const s = toScreen(p);
        const off = tileOffset((placed.radius.get(id) ?? 10) * view.s);
        return (
          // Up and to the right, on the rim: the caption sits below the dot.
          <g
            key={id}
            data-testid="graph-mode-status-tile"
            data-node-id={id}
            data-stage={stage}
            transform={`translate(${s.x + off - 10} ${s.y - off - 10})`}
          >
            <TileGlyph stage={stage} />
          </g>
        );
      })}
      {stops.map((c, i) => {
        const p = placed.pos.get(c.id);
        if (!p) return null;
        const s = toScreen(p);
        const r = (placed.radius.get(c.id) ?? 10) * view.s;
        return (
          <g key={c.id} transform={`translate(${s.x} ${s.y - r - 16})`}>
            <circle r={11} fill="var(--info)" stroke="var(--ink-0)" strokeWidth={2} />
            <text textAnchor="middle" dy="0.35em" fontSize={11} fontWeight={700} fill="var(--ink-0)" className="font-sans">
              {i === stops.length - 1 ? "★" : i + 1}
            </text>
          </g>
        );
      })}
    </g>
  );
}

export function GraphModeCanvas({ gm, nodes, view, setView, width, height, showTiles = true }: Props) {
  const ref = React.useRef<SVGSVGElement | null>(null);
  useWheelZoom(ref, setView);
  const pan = usePan(setView, () => gm.selectConcept(null));
  // Shared with the dashboard through GRAPH_COLOR_STORAGE_KEY, so switching
  // screens keeps the colours the student chose.
  const [colorMode] = useGraphColorMode();
  const mastery = colorMode === "mastery";
  return (
    <svg
      ref={ref}
      width={width}
      height={height}
      data-testid="graph-mode-canvas"
      aria-label="Knowledge map"
      className="block cursor-grab touch-none select-none active:cursor-grabbing"
      data-color-mode={colorMode}
      {...pan}
    >
      <g transform={`translate(${view.x} ${view.y}) scale(${view.s})`}>
        <Links gm={gm} view={view} />
        <BridgeArc gm={gm} view={view} />
        <WhatIfFlow gm={gm} view={view} />
        <RouteRoad gm={gm} view={view} />
        <Nodes gm={gm} nodes={nodes} view={view} mastery={mastery} />
      </g>
      {showTiles && <Overlay gm={gm} view={view} />}
    </svg>
  );
}
