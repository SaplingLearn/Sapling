"use client";

/**
 * Graph Mode's map: the world layer. Course washes, the links, the lines a
 * tool draws (route, trace, what-if, bridge arc), the travelling dots and
 * every node, all in world units under the view transform `useStage` writes
 * each frame (build spec U4–U6, M13, M16–M29).
 *
 * Text that must stay readable rides on the twin layer (`GraphModeOverlay`);
 * the dotted ground is `GraphModeBackdrop`.
 */
import React from "react";
import { cn } from "@/lib/cn";
import type { GraphNode } from "@/lib/data";
import { MASTERY_PALETTE } from "@/lib/graph/nodeStyle";
import type { Pt } from "@/lib/graphMode/camera";
import { bridgeArc, chainPath, hoverPaths, linkOpacity, linkPaths, linkWidths, ownPaths, whatIfPath } from "@/lib/graphMode/lines";
import type { Look } from "@/lib/graphMode/look";
import { pulseAt, pulsesFor, type Pulse } from "@/lib/graphMode/pulses";
import { linkDim } from "@/lib/graphMode/scene";
import { isRovingKey, nextSpot } from "./roving";
import { StatusTile } from "./StatusTile";
import type { GraphModeState } from "./useGraphMode";
import type { Frame, OnTravel } from "./useMorph";
import type { Stage } from "./useStage";

type Props = {
  gm: GraphModeState;
  stage: Stage;
  nodes: GraphNode[];
  looks: Look[];
  reduced: boolean;
  /** Crossing from or to the dashboard: the morph paints the map, not React. */
  moving?: boolean;
  /** Where the morph hands each frame to the map's painters. */
  onTravel?: OnTravel;
};

const noTravel: OnTravel = () => () => {};

/** The morph's painters run outside React, on what React last drew. */
function useLatest<T>(value: T): React.RefObject<T> {
  const ref = React.useRef(value);
  React.useLayoutEffect(() => {
    ref.current = value;
  });
  return ref;
}

/** A node's world offset this frame from where React drew it, or none. */
function offsetOf(frame: Frame | null, id: string, x: number, y: number): string | null {
  const at = frame?.pos.get(id);
  return at ? `${(at.x - x).toFixed(1)}px ${(at.y - y).toFixed(1)}px` : null;
}

function put(el: HTMLElement | SVGElement, prop: string, value: string | null) {
  if (value == null) el.style.removeProperty(prop);
  else el.style.setProperty(prop, value);
}

const ABS = "absolute left-0 top-0";

/** The signal motions (6.2): rings and motes round the one concept playing them. */
/** The rings and motes a status moves with (U17, M21); still under reduced motion. */
export function NodeMotion({ look }: { look: Pick<Look, "r" | "motion"> }) {
  const { r, motion } = look;
  if (!motion) return null;
  const ring = { left: -(r + 5), top: -(r + 5), width: 2 * r + 10, height: 2 * r + 10 };
  const wide = { left: -(r + 13), top: -(r + 13), width: 2 * r + 26, height: 2 * r + 26 };
  const m1 = -r * 0.6 - 2;
  const m2 = r * 0.6 - 2;
  const pulse = "absolute rounded-full animate-gm-ring motion-reduce:animate-none";
  const mote = "absolute size-1 rounded-full motion-reduce:hidden";
  switch (motion) {
    case "grow":
      return (
        <>
          <div aria-hidden="true" style={ring} className={cn(pulse, "border-(length:--gm-stroke) border-positive")} />
          <div aria-hidden="true" style={ring} className={cn(pulse, "border-(length:--gm-stroke) border-positive [--gm-wait:1.4s] [animation-delay:var(--gm-wait)] motion-reduce:hidden")} />
          <div aria-hidden="true" style={{ left: m1, top: -r - 4 }} className={cn(mote, "animate-gm-rise bg-sap-400")} />
          <div aria-hidden="true" style={{ top: -r - 4 }} className={cn(mote, "-left-0.5 animate-gm-rise bg-positive [--gm-wait:.9s] [animation-delay:var(--gm-wait)]")} />
          <div aria-hidden="true" style={{ left: m2, top: -r - 4 }} className={cn(mote, "animate-gm-rise bg-sap-300 [--gm-wait:1.7s] [animation-delay:var(--gm-wait)]")} />
        </>
      );
    case "fade":
      return (
        <>
          <div aria-hidden="true" style={ring} className="absolute rounded-full border-(length:--gm-stroke) border-dashed border-ink-400 opacity-85 animate-gm-spin motion-reduce:animate-none" />
          <div aria-hidden="true" style={{ left: m1, top: r }} className={cn(mote, "animate-gm-fall bg-ink-300")} />
          <div aria-hidden="true" style={{ left: m2, top: r }} className={cn(mote, "animate-gm-fall bg-ink-400 [--gm-wait:1.6s] [animation-delay:var(--gm-wait)]")} />
        </>
      );
    case "knot":
      return (
        <>
          <div aria-hidden="true" style={ring} className="absolute rounded-full border-2 border-state-struggle opacity-55 animate-gm-halo motion-reduce:animate-none" />
          <div aria-hidden="true" style={ring} className={cn(pulse, "border-(length:--gm-stroke) border-state-struggle [--gm-beat:3.2s] [animation-duration:var(--gm-beat)] motion-reduce:hidden")} />
        </>
      );
    case "spin":
      return (
        <>
          <div aria-hidden="true" style={ring} className="absolute box-border rounded-full border-(length:--gm-stroke-arc) border-transparent border-r-warn border-t-warn animate-gm-spin [--gm-beat:1.2s] [animation-duration:var(--gm-beat)] motion-reduce:animate-none" />
          <div aria-hidden="true" style={wide} className="absolute box-border rounded-full border-(length:--gm-stroke) border-transparent border-b-warn opacity-60 animate-gm-spin [animation-direction:reverse] [--gm-beat:2.4s] [animation-duration:var(--gm-beat)] motion-reduce:animate-none" />
        </>
      );
    case "plateau":
      return (
        <div
          aria-hidden="true"
          style={wide}
          className="absolute rounded-full bg-[radial-gradient(closest-side,color-mix(in_srgb,var(--state-progress)_55%,transparent),transparent)] animate-gm-halo [--gm-beat:4.5s] [animation-duration:var(--gm-beat)] motion-reduce:animate-none"
        />
      );
    case "ready":
      return (
        <>
          <div aria-hidden="true" style={ring} className={cn(pulse, "border-2 border-info [--gm-beat:2.2s] [animation-duration:var(--gm-beat)]")} />
          <div aria-hidden="true" style={{ left: m2, top: m1 }} className={cn(mote, "animate-gm-glow bg-info")} />
          <div aria-hidden="true" style={{ left: m1, top: m2 }} className={cn(mote, "animate-gm-glow bg-info [--gm-wait:.8s] [animation-delay:var(--gm-wait)]")} />
        </>
      );
  }
}

const BADGE_TONE = {
  ready: "bg-info/13 text-info",
  exam: "bg-ink-400/16 text-gm-exam",
  quiet: "text-text-muted",
  bridges: "bg-state-progress/18 text-gm-bridge",
} as const;

const HALO = "[text-shadow:var(--gm-text-halo-sm)]";

function NodeLabel({ look }: { look: Look }) {
  if (look.hub) {
    return (
      <>
        <div
          style={{ top: look.labelTop, fontSize: look.fontSize, color: look.fill }}
          className={cn("pointer-events-none absolute left-0 -translate-x-1/2 whitespace-nowrap font-serif font-semibold", HALO)}
        >
          {look.label}
        </div>
        {look.badge && (
          <div
            data-testid="graph-mode-hub-badge"
            style={{ top: look.badge.top, fontSize: look.badge.fontSize, padding: `${look.badge.padY}px ${look.badge.padX}px` }}
            className={cn("pointer-events-none absolute left-0 -translate-x-1/2 whitespace-nowrap rounded-full font-bold", BADGE_TONE[look.badge.tone])}
          >
            {look.badge.text}
          </div>
        )}
      </>
    );
  }
  return (
    <div
      style={{ top: look.labelTop, fontSize: look.fontSize, opacity: look.labelOpacity }}
      className={cn(
        "pointer-events-none absolute left-0 -translate-x-1/2 whitespace-nowrap text-text-dim transition-opacity duration-300",
        look.bold ? "font-bold" : "font-medium",
        HALO,
      )}
    >
      {look.label}
    </div>
  );
}

type NodeProps = {
  look: Look;
  /** The one node in the tab order (a roving tabindex). */
  tabStop: boolean;
  onEnter: (id: string, focused: boolean) => void;
  onLeave: (id: string) => void;
  onActivate: (look: Look) => void;
};

/** Equal values, or two objects whose own values are equal. */
function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  const x = a as Record<string, unknown>;
  const y = b as Record<string, unknown>;
  const keys = Object.keys(x);
  return keys.length === Object.keys(y).length && keys.every((k) => x[k] === y[k]);
}

/** A look is rebuilt whenever the scene is; a node redraws only when its own changed. */
export function sameNode(a: NodeProps, b: NodeProps): boolean {
  if (a.tabStop !== b.tabStop || a.onEnter !== b.onEnter || a.onLeave !== b.onLeave || a.onActivate !== b.onActivate) return false;
  if (a.look === b.look) return true;
  const keys = Object.keys(a.look) as (keyof Look)[];
  return keys.length === Object.keys(b.look).length && keys.every((k) => sameValue(a.look[k], b.look[k]));
}

const MapNode = React.memo(function MapNode({ look, tabStop, onEnter, onLeave, onActivate }: NodeProps) {
  const { r, hit } = look;
  return (
    <div
      data-testid="graph-node"
      data-node-id={look.id}
      data-hub={look.hub || undefined}
      data-motion={look.motion || undefined}
      style={{ transform: `translate(${look.x.toFixed(1)}px, ${look.y.toFixed(1)}px)`, opacity: look.vis }}
      className={cn(ABS, "transition-opacity duration-450")}
    >
      <NodeMotion look={look} />
      {look.ghost != null && (
        <div
          aria-hidden="true"
          data-testid="graph-mode-ghost"
          style={{ left: -look.ghost / 2, top: -look.ghost / 2, width: look.ghost, height: look.ghost, borderWidth: look.line }}
          className="absolute box-border rounded-full border-dashed border-ink-400 opacity-85"
        />
      )}
      {look.selected && (
        <div
          aria-hidden="true"
          data-testid="graph-mode-picked"
          style={{ left: -(r + 5), top: -(r + 5), width: 2 * r + 10, height: 2 * r + 10, borderWidth: look.line, boxShadow: `0 0 0 ${look.line}px color-mix(in srgb, var(--sap-300) 35%, transparent)` }}
          className="absolute box-border rounded-full border-solid border-brand-forest-bright"
        />
      )}
      <div data-grow className={cn(ABS, look.motion === "knot" && "animate-gm-shake motion-reduce:animate-none")}>
        <svg aria-hidden="true" width="2" height="2" style={{ filter: look.filter ?? undefined }} className={cn(ABS, "overflow-visible transition-[filter] duration-600")}>
          <path
            data-testid="graph-node-circle"
            d={look.d}
            strokeLinejoin="round"
            style={{ fill: look.fill, fillOpacity: look.fillOpacity, stroke: look.fill, strokeOpacity: look.strokeOpacity, strokeWidth: look.strokeWidth }}
          />
        </svg>
      </div>
      {look.tile && (
        <div
          aria-hidden="true"
          data-testid="graph-mode-status-tile"
          data-node-id={look.id}
          data-stage={look.tile.stage}
          style={{ left: look.tile.x, top: look.tile.y, transform: `scale(${look.tile.k.toFixed(3)})` }}
          className="pointer-events-none absolute size-0"
        >
          <div className={cn("absolute -left-2.5 -top-2.5 size-5 rounded-sm shadow-(--gm-shadow-tile) transition-transform duration-250", look.tile.hovered && "scale-[1.18]")}>
            <StatusTile stage={look.tile.stage} size={20} />
          </div>
        </div>
      )}
      <button data-testid="graph-mode-node"
        type="button"
        aria-label={look.name}
        tabIndex={tabStop ? 0 : -1}
        onPointerEnter={() => onEnter(look.id, false)}
        onPointerLeave={() => onLeave(look.id)}
        onFocus={() => onEnter(look.id, true)}
        onBlur={() => onLeave(look.id)}
        onClick={() => onActivate(look)}
        style={{ left: -hit, top: -hit, width: 2 * hit, height: 2 * hit }}
        className="absolute cursor-pointer touch-none rounded-full border-0 bg-transparent p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-forest-bright"
      />
      <NodeLabel look={look} />
    </div>
  );
}, sameNode);

/** A soft wash of each course's colour behind its cluster (M13). */
type WashProps = { nodes: GraphNode[]; pos: ReadonlyMap<string, Pt>; mastery: boolean; course: string | null; onTravel: OnTravel };

function Washes({ nodes, pos, mastery, course, onTravel }: WashProps) {
  const ref = React.useRef<HTMLDivElement | null>(null);
  const drawn = useLatest(pos);
  React.useEffect(() => onTravel((frame) => {
    for (const el of ref.current?.querySelectorAll<HTMLElement>("[data-wash-id]") ?? []) {
      const id = el.dataset.washId ?? "";
      const at = drawn.current.get(id);
      put(el, "translate", at ? offsetOf(frame, id, at.x, at.y) : null);
    }
  }), [onTravel, drawn]);
  return (
    <div ref={ref} className="contents">
      {nodes.filter((n) => n.is_subject_root).map((n) => {
        const at = pos.get(n.id);
        if (!at) return null;
        const tint = mastery ? "color-mix(in srgb, var(--sap-300) 10%, transparent)" : `color-mix(in srgb, ${n.color} 8.5%, transparent)`;
        return (
          <div
            key={n.id}
            aria-hidden="true"
            data-wash-id={n.id}
            style={{ left: at.x, top: at.y, "--gm-wash": tint } as React.CSSProperties}
            className={cn("pointer-events-none absolute -ml-112.5 -mt-112.5 size-225 rounded-full bg-[radial-gradient(closest-side,var(--gm-wash),transparent)] transition-opacity duration-800", course && course !== (n.course_id || n.id) && "opacity-30")}
          />
        );
      })}
    </div>
  );
}

const PULSE_FILL: Record<Pulse["tone"], string> = { grow: "fill-positive", ready: "fill-info", fade: "fill-ink-400" };

/** The dots travelling along links while the map is at rest (M25). */
function Pulses({ gm, stage, reduced, moving }: Pick<Props, "gm" | "stage" | "reduced" | "moving">) {
  const { model, placed, scene, pending } = gm;
  const pulses = React.useMemo(() => pulsesFor(model), [model]);
  const show = !reduced && !pending && !moving && !scene.lens && !scene.keyStage && !scene.trace && !scene.circled && !scene.route && !scene.whatIf && !scene.course;
  const refs = React.useRef<(SVGGElement | null)[]>([]);
  const { onFrame } = stage;
  React.useEffect(() => {
    if (!show) return;
    return onFrame((live) => {
      pulses.forEach((p, i) => {
        const g = refs.current[i];
        const a = placed.pos.get(p.from);
        const b = placed.pos.get(p.to);
        if (!g || !a || !b) return;
        const { along, glow } = pulseAt(p.speed, i, live.t);
        g.setAttribute("transform", `translate(${(a.x + (b.x - a.x) * along).toFixed(1)} ${(a.y + (b.y - a.y) * along).toFixed(1)})`);
        g.style.opacity = glow.toFixed(3);
      });
    });
  }, [show, pulses, placed, onFrame]);
  if (!show) return null;
  return (
    <>
      {pulses.map((p, i) => (
        <g
          key={`${p.from}>${p.to}`}
          data-testid="graph-mode-pulse"
          data-tone={p.tone}
          ref={(el) => {
            refs.current[i] = el;
          }}
          className={cn("opacity-0", PULSE_FILL[p.tone])}
        >
          <circle r="9" className="opacity-25" />
          <circle r="3.6" />
        </g>
      ))}
    </>
  );
}

/** The dotted lines that flow: one dash period per cycle, at the prototype's px per second. */
const FLOW = "animate-gm-flow motion-reduce:animate-none";

function ToolLines({ gm, s, looks }: { gm: GraphModeState; s: number; looks: ReadonlyMap<string, Look> }) {
  const { placed, scene, tool, activeBridges } = gm;
  const pos = placed.pos;
  const trace = tool.kind === "trace" ? chainPath(tool.chain.map((c) => c.id), pos) : "";
  const route = tool.kind === "route"
    ? chainPath([...(tool.route.from ? [tool.route.from.id] : []), ...tool.route.stops.map((c) => c.id)], pos)
    : "";
  const pretend = scene.whatIf ? whatIfPath(placed.links, pos, scene.whatIf.picked) : "";
  const arcs = activeBridges.flatMap((b) => {
    const from = pos.get(b.known.id);
    const to = pos.get(b.learn.id);
    if (!from || !to) return [];
    return [bridgeArc(from, to, looks.get(b.known.id)?.r ?? 0, looks.get(b.learn.id)?.r ?? 0, s)];
  });
  const arc = arcs.map((a) => a.d).join("");
  const heads = arcs.map((a) => a.head).join("");
  const fade = "transition-opacity duration-400";
  return (
    <>
      {arc && (
        <g data-testid="graph-mode-bridge-arc">
          <path d={arc} fill="none" strokeLinecap="round" style={{ strokeWidth: 7 / s }} className="stroke-bg-panel/90" />
          <path
            d={arc}
            fill="none"
            strokeLinecap="round"
            style={{ strokeWidth: 2.6 / s, strokeDasharray: `${7 / s} ${5 / s}`, "--gm-period": 12 / s } as React.CSSProperties}
            className={cn("stroke-gm-bridge-line [--gm-beat:857ms] [animation-duration:var(--gm-beat)]", FLOW)}
          />
          <path d={heads} strokeLinejoin="round" style={{ strokeWidth: 2.6 / s }} className="fill-gm-bridge stroke-gm-bridge" />
        </g>
      )}
      {pretend && (
        <path
          data-testid="graph-mode-whatif-line"
          d={pretend}
          fill="none"
          strokeLinecap="round"
          style={{ strokeWidth: 3.2 / s, strokeDasharray: `0.01 ${9 / s}`, "--gm-period": 9 / s } as React.CSSProperties}
          className={cn("stroke-positive [--gm-beat:300ms] [animation-duration:var(--gm-beat)]", FLOW, fade)}
        />
      )}
      {route && (
        <g data-testid="graph-mode-route-line" className={fade}>
          <path d={route} fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ strokeWidth: 9 / s }} className="stroke-bg-panel/95" />
          <path d={route} fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ strokeWidth: 3.6 / s }} className="stroke-brand-forest" />
        </g>
      )}
      {trace && (
        <g data-testid="graph-mode-trace-line" className={fade}>
          <path d={trace} fill="none" strokeLinecap="round" strokeLinejoin="round" style={{ strokeWidth: 12 / s }} className="stroke-warn/18" />
          <path
            d={trace}
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            style={{ strokeWidth: 3.4 / s, strokeDasharray: `0.01 ${10 / s}`, "--gm-period": 10 / s } as React.CSSProperties}
            className={cn("stroke-warn [--gm-beat:417ms] [animation-duration:var(--gm-beat)]", FLOW)}
          />
        </g>
      )}
    </>
  );
}

const linkKey = (p: { anchor: boolean; courseId: string }) => `${p.anchor ? "a" : "e"}:${p.courseId}`;

function Links({ gm, stage, nodes, looks, reduced, moving, onTravel = noTravel }: Props) {
  const { s, lean } = stage.zoom;
  const { placed, scene, colorMode, hoverId, rowFocus } = gm;
  const mastery = colorMode === "mastery";
  const byId = React.useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const lookById = React.useMemo(() => new Map(looks.map((l) => [l.id, l])), [looks]);
  const courseColor = React.useMemo(() => {
    const out = new Map<string, string>();
    for (const n of nodes) if (n.is_subject_root) out.set(n.course_id || n.id, n.color);
    return out;
  }, [nodes]);
  const courseOf = React.useCallback((id: string) => byId.get(id)?.course_id || id, [byId]);
  const paths = React.useMemo(() => linkPaths(placed.links, placed.pos, courseOf), [placed, courseOf]);
  // Each morph frame redraws the links between that frame's places, then
  // puts back the paths React drew.
  const svg = React.useRef<SVGSVGElement | null>(null);
  const drawn = useLatest({ links: placed.links, paths, courseOf });
  React.useEffect(() => onTravel((frame) => {
    const { links, paths: rest, courseOf: of } = drawn.current;
    const now = frame ? linkPaths(links, frame.pos, of) : rest;
    const byKey = new Map(now.map((p) => [linkKey(p), p.d]));
    for (const el of svg.current?.querySelectorAll<SVGPathElement>("path[data-link]") ?? []) {
      const d = byKey.get(el.dataset.link ?? "");
      if (d != null) el.setAttribute("d", d);
    }
  }), [onTravel, drawn]);
  const widths = linkWidths(s, lean);
  const opacity = linkOpacity(mastery, lean, linkDim(scene));
  const hover = scene.hover ? hoverPaths(placed.links, placed.pos, scene.hover) : null;
  // The hovered node's own links, when hovering does not light a neighbourhood
  // (a course, or a bridge's end), or the one concept a row points at.
  const ownId = scene.hover ? null : hoverId ?? (rowFocus?.length === 1 ? rowFocus[0] : null);
  const own = ownId ? ownPaths(placed.links, placed.pos, ownId) : "";
  const ownColor = mastery ? MASTERY_PALETTE.hub : byId.get(ownId ?? "")?.color;
  return (
    <svg ref={svg} aria-hidden="true" width="1440" height="900" className={cn(ABS, "overflow-visible")}>
      {paths.map((p) => (
        <path
          key={linkKey(p)}
          data-link={linkKey(p)}
          d={p.d}
          fill="none"
          strokeLinecap="butt"
          style={{
            stroke: mastery ? MASTERY_PALETTE.hub : courseColor.get(p.courseId) ?? "var(--ink-400)",
            strokeWidth: p.anchor ? widths.anchor : widths.edge,
            // Another course's links fall to .15 while one course is shown.
            strokeOpacity: (p.anchor ? opacity.anchor : opacity.edge) * (scene.course && p.courseId !== scene.course ? 0.15 : 1),
          }}
          className="transition-[stroke-opacity] duration-400"
        />
      ))}
      {own && <path d={own} fill="none" strokeLinecap="round" strokeWidth="4.6" strokeOpacity="0.9" style={{ stroke: ownColor }} />}
      {hover?.up && <path data-testid="graph-mode-needs-links" d={hover.up} fill="none" strokeLinecap="round" strokeOpacity="0.8" style={{ strokeWidth: 3 / s }} className="stroke-gm-needs" />}
      {hover?.down && <path data-testid="graph-mode-unlocks-links" d={hover.down} fill="none" strokeLinecap="round" strokeOpacity="0.8" style={{ strokeWidth: 3 / s }} className="stroke-info" />}
      <ToolLines gm={gm} s={s} looks={lookById} />
      <Pulses gm={gm} stage={stage} reduced={reduced} moving={moving} />
    </svg>
  );
}

/** Each node's place and size this morph frame, over the place React drew it at. */
function useNodePainter(onTravel: OnTravel, root: React.RefObject<HTMLDivElement | null>, looks: Look[]) {
  const byId = useLatest(React.useMemo(() => new Map(looks.map((l) => [l.id, l])), [looks]));
  React.useEffect(() => onTravel((frame) => {
    for (const el of root.current?.querySelectorAll<HTMLElement>(":scope > [data-testid='graph-node']") ?? []) {
      const id = el.dataset.nodeId ?? "";
      const look = byId.current.get(id);
      put(el, "translate", look ? offsetOf(frame, id, look.x, look.y) : null);
      const grow = el.querySelector<HTMLElement>(":scope > [data-grow]");
      const k = frame?.grow.get(id);
      if (grow) put(grow, "scale", k == null ? null : k.toFixed(4));
    }
  }), [onTravel, root, byId]);
}

/**
 * The nodes are one tab stop: the arrows move between them by where they
 * sit (`roving.ts`), and a node moved to off screen is flown into view.
 */
function useRoving(gm: GraphModeState, stage: Stage, looks: Look[], root: React.RefObject<HTMLDivElement | null>) {
  const [rover, setRover] = React.useState<string | null>(null);
  const tabStop = rover && looks.some((l) => l.id === rover) ? rover : looks[0]?.id ?? null;
  const act = useLatest({ gm, looks, tabStop, fly: stage.fly });

  const onEnter = React.useCallback((id: string, focused: boolean) => {
    if (focused) setRover(id);
    act.current.gm.setHoverId(id);
  }, [act]);
  const onLeave = React.useCallback((id: string) => {
    act.current.gm.setHoverId((cur) => (cur === id ? null : cur));
  }, [act]);
  const onActivate = React.useCallback((look: Look) => {
    const { gm: g } = act.current;
    if (look.hub) g.selectCourse(look.courseId);
    else g.selectConcept(look.id);
  }, [act]);

  const onKeyDown = React.useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    const from = (e.target as Element).closest?.("[data-testid='graph-node']")?.getAttribute("data-node-id");
    if (!from || !isRovingKey(e.key)) return;
    e.preventDefault();
    const { looks: all, fly } = act.current;
    const to = nextSpot(all, from, e.key);
    const look = all.find((l) => l.id === to);
    const button = [...(root.current?.querySelectorAll<HTMLElement>("[data-testid='graph-node']") ?? [])]
      .find((el) => el.getAttribute("data-node-id") === to)
      ?.querySelector<HTMLButtonElement>("[data-testid='graph-mode-node']");
    if (!look || !button) return;
    setRover(look.id);
    button.focus({ preventScroll: true });
    const box = button.getBoundingClientRect();
    if (box.right < 0 || box.bottom < 0 || box.left > window.innerWidth || box.top > window.innerHeight) fly(look.x, look.y);
  }, [act, root]);

  return { tabStop, onEnter, onLeave, onActivate, onKeyDown };
}

export const GraphModeCanvas = React.memo(function GraphModeCanvas(props: Props) {
  const { gm, stage, nodes, looks, onTravel = noTravel } = props;
  const cursor = gm.lassoOn ? "cursor-crosshair" : stage.panning ? "cursor-grabbing" : "cursor-grab";
  const root = React.useRef<HTMLDivElement | null>(null);
  useNodePainter(onTravel, root, looks);
  const roving = useRoving(gm, stage, looks, root);
  const { bind } = stage;
  const setRoot = React.useCallback((el: HTMLDivElement | null) => {
    root.current = el;
    bind.world(el);
  }, [bind]);
  return (
    <div
      ref={setRoot}
      data-testid="graph-mode-canvas"
      role="group"
      aria-label="Concepts on the map. Arrow keys move between them."
      onPointerDown={stage.onWorldDown}
      onKeyDown={roving.onKeyDown}
      style={{ left: stage.off.x, top: stage.off.y }}
      className={cn("absolute h-225 w-360 touch-none origin-center", cursor)}
    >
      <Washes nodes={nodes} pos={gm.placed.pos} mastery={gm.colorMode === "mastery"} course={gm.scene.course} onTravel={onTravel} />
      <Links {...props} />
      {looks.map((look) => (
        <MapNode
          key={look.id}
          look={look}
          tabStop={look.id === roving.tabStop}
          onEnter={roving.onEnter}
          onLeave={roving.onLeave}
          onActivate={roving.onActivate}
        />
      ))}
    </div>
  );
});
