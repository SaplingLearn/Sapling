"use client";

/**
 * What rides on the map without scaling with it (build spec M11, M24, M26,
 * M27, M30–M32): the twin layer carries the short labels, the route's pins
 * and a bridge's pills under the map's own tilt; the pointer layer, outside
 * the tilt, carries Clov's rings, the line back to its message and the lasso
 * outline, each placed through `project()` so it lands on the tilted map.
 */
import React from "react";
import { cn } from "@/lib/cn";
import { CX, CY, project, tileOffset, toScreen, type Pt } from "@/lib/graphMode/camera";
import { bridgeArc } from "@/lib/graphMode/lines";
import { whisperOffset, type Look } from "@/lib/graphMode/look";
import { pct } from "@/lib/graphMode/model";
import { whisperFor, whisperOpacity, type Tone, type WhisperFacts } from "@/lib/graphMode/scene";
import { textScale } from "@/lib/graphMode/camera";
import type { GraphModeState } from "./useGraphMode";
import type { Stage, StageLive } from "./useStage";

type Props = { gm: GraphModeState; stage: Stage; looks: Look[]; facts: WhisperFacts };

const TONE: Record<Tone, string> = {
  grow: "text-positive",
  fade: "text-ink-400",
  knot: "text-state-struggle",
  spin: "text-warn",
  plateau: "text-gm-bridge-line",
  ready: "text-info",
};

/** A world point on the twin layer: scaled about the centre, never transformed. */
const onTwin = (p: Pt, s: number): Pt => ({ x: CX + (p.x - CX) * s, y: CY + (p.y - CY) * s });

const short = (name: string) => (name.length > 24 ? `${name.slice(0, 23)}…` : name);

const PILL = "absolute flex -translate-x-1/2 -translate-y-1/2 items-center gap-[5px] whitespace-nowrap rounded-full border px-2 py-0.5 text-[11.5px] shadow-[0_2px_8px_color-mix(in_srgb,var(--ink-800)_10%,transparent)] animate-gm-pop [animation-duration:250ms] motion-reduce:animate-none";

function BridgePills({ gm, s, lookById }: { gm: GraphModeState; s: number; lookById: ReadonlyMap<string, Look> }) {
  const { placed, activeBridges, hoverId, model } = gm;
  return (
    <>
      {activeBridges.map((b) => {
        const from = placed.pos.get(b.known.id);
        const to = placed.pos.get(b.learn.id);
        if (!from || !to) return null;
        const arc = bridgeArc(from, to, lookById.get(b.known.id)?.r ?? 0, lookById.get(b.learn.id)?.r ?? 0, s);
        const mid = onTwin(arc.mid, s);
        const ends: [typeof b.known, Pt, string][] = [
          [b.known, from, `You know ${short(b.known.name)} · ${pct(b.known.p)}%`],
          [b.learn, to, `Learn ${short(b.learn.name)} from it · ${pct(b.learn.p)}%`],
        ];
        return (
          <React.Fragment key={b.id}>
            <div data-testid="graph-mode-bridge-pill" style={{ left: mid.x, top: mid.y }} className={cn(PILL, "border-gm-bridge-line/55 bg-bg-panel/95 font-bold text-gm-bridge")}>
              same idea
            </div>
            {ends.map(([c, at, text]) => {
              if (c.id === hoverId) return null;
              const sc = onTwin(at, s);
              const rs = (lookById.get(c.id)?.r ?? 0) * s;
              return (
                <div key={c.id} style={{ left: sc.x, top: sc.y - rs - 20 }} className={cn(PILL, "border-gm-line bg-white/92 font-semibold text-text")}>
                  <span style={{ background: model.courses.get(c.courseId)?.color }} className="size-[7px] rounded-full" />
                  {text}
                </div>
              );
            })}
          </React.Fragment>
        );
      })}
    </>
  );
}

function RoutePins({ gm, s, lean, lookById }: { gm: GraphModeState; s: number; lean: number; lookById: ReadonlyMap<string, Look> }) {
  if (gm.tool.kind !== "route") return null;
  const stops = gm.tool.route.stops;
  const opacity = (1 - lean * 0.5) * Math.max(0.35, Math.min(1, (s - 0.3) / 0.3));
  return (
    <>
      {stops.map((c, i) => {
        const at = gm.placed.pos.get(c.id);
        if (!at) return null;
        const sc = onTwin(at, s);
        const off = tileOffset((lookById.get(c.id)?.r ?? 0) * s, 0);
        return (
          <div
            key={c.id}
            aria-hidden="true"
            data-testid="graph-mode-route-pin"
            style={{ left: sc.x - off, top: sc.y - off, opacity }}
            className="absolute -ml-2.5 -mt-2.5 grid size-5 place-items-center rounded-full bg-brand-forest text-[11px] font-bold tabular-nums text-white shadow-[0_0_0_2px_var(--bg-panel),0_2px_6px_color-mix(in_srgb,var(--ink-800)_25%,transparent)]"
          >
            {i === stops.length - 1 ? (
              <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2.4" strokeLinejoin="round">
                <path d="M6 21V4h11l-2 4 2 4H6" />
              </svg>
            ) : (
              i + 1
            )}
          </div>
        );
      })}
    </>
  );
}

function Whispers({ gm, s, lean, looks, facts }: { gm: GraphModeState; s: number; lean: number; looks: Look[]; facts: WhisperFacts }) {
  const opacity = whisperOpacity(s, lean);
  const fontSize = 11.5 * textScale(s);
  if (gm.pending) return null;
  return (
    <>
      {looks.map((look) => {
        const c = look.hub ? null : gm.model.concepts.get(look.id);
        const w = c && whisperFor(gm.scene, c, facts);
        // While one course is shown, the others' labels are off.
        if (!w || (gm.scene.course && c.courseId !== gm.scene.course)) return null;
        const sc = onTwin(look, s);
        const off = whisperOffset(look.r * s, s, lean);
        return (
          <div
            key={look.id}
            data-testid="graph-mode-whisper"
            data-node-id={look.id}
            style={{ left: sc.x + off.x, top: sc.y + off.y, fontSize, opacity }}
            className={cn("absolute whitespace-nowrap font-semibold transition-opacity duration-[450ms] [text-shadow:0_0_8px_var(--gm-halo),0_0_3px_var(--gm-halo),0_0_1px_var(--gm-halo)]", TONE[w.tone])}
          >
            {w.text}
          </div>
        );
      })}
    </>
  );
}

/** The twin layer: same tilt as the map, no scale. */
export function GraphModeOverlay({ gm, stage, looks, facts }: Props) {
  const { s, lean } = stage.zoom;
  const lookById = React.useMemo(() => new Map(looks.map((l) => [l.id, l])), [looks]);
  return (
    <div
      ref={(el) => stage.bind.twin(el)}
      style={{ left: stage.off.x, top: stage.off.y }}
      className="pointer-events-none absolute h-[900px] w-[1440px] origin-[720px_450px]"
    >
      <div ref={(el) => stage.bind.twinInner(el)} className="absolute left-0 top-0">
        <BridgePills gm={gm} s={s} lookById={lookById} />
        <RoutePins gm={gm} s={s} lean={lean} lookById={lookById} />
        <Whispers gm={gm} s={s} lean={lean} looks={looks} facts={facts} />
      </div>
    </div>
  );
}

/** Rings show on at most this many concepts (M31). */
const MAX_RINGS = 14;
/** A new message's rings wait for its typing dots to be under way. */
const RING_DELAY_MS = 330;

type Ring = { c: Pt; r: number };

function ringsAt(live: StageLive, ids: readonly string[], pos: ReadonlyMap<string, Pt>, radius: (id: string) => number): Ring[] {
  const out: Ring[] = [];
  for (const id of ids.slice(0, MAX_RINGS)) {
    const at = pos.get(id);
    if (!at) continue;
    const c = project(toScreen(at, live.view), live.view);
    const edge = project(toScreen({ x: at.x + radius(id), y: at.y }, live.view), live.view);
    out.push({ c, r: Math.max(8, Math.hypot(edge.x - c.x, edge.y - c.y) + 5) });
  }
  return out;
}

/** The dotted curve from a message or a row to the nearest ring (M32). */
function lineTo(org: Pt, rings: Ring[]): { d: string; end: Pt } | null {
  const visible = rings.filter((g) => g.c.x > -40 && g.c.x < 1480 && g.c.y > -40 && g.c.y < 940);
  if (!visible.length) return null;
  const near = visible.reduce((a, b) => (Math.hypot(a.c.x - org.x, a.c.y - org.y) <= Math.hypot(b.c.x - org.x, b.c.y - org.y) ? a : b));
  const ux = org.x - near.c.x;
  const uy = org.y - near.c.y;
  const ul = Math.hypot(ux, uy) || 1;
  const ex = near.c.x + (ux / ul) * (near.r + 4);
  const ey = near.c.y + (uy / ul) * (near.r + 4);
  return {
    d: `M${org.x},${org.y.toFixed(1)} C${org.x - 120},${org.y.toFixed(1)} ${(ex + (ux / ul) * 110).toFixed(1)},${(ey + (uy / ul) * 110).toFixed(1)} ${ex.toFixed(1)},${ey.toFixed(1)}`,
    end: { x: ex, y: ey },
  };
}

/** Where the line starts: the hovered row, else Clov's newest bubble. */
function originOf(root: HTMLElement, off: Pt): Pt | null {
  const el = root.querySelector('[data-row-hover="1"]') ?? root.querySelector('[data-now="1"]');
  if (!el) return null;
  const rb = root.getBoundingClientRect();
  const eb = el.getBoundingClientRect();
  return { x: Math.round(eb.left - rb.left) - 3 - off.x, y: eb.top - rb.top + Math.min(18, eb.height / 2) - off.y };
}

/** Clov's pointer and the lasso outline: outside the tilt, placed through it. */
export function GraphModePointer({ gm, stage, looks, cardOpen }: Omit<Props, "facts"> & { cardOpen: boolean }) {
  const { rowFocus, clov, scene, panelsShown, placed } = gm;
  // A bridge draws its own arc: no rings and no line on top of it.
  const bridgeOnly = scene.lens === "bridges" || clov.message.bridgeId != null;
  const ids = React.useMemo(
    () => (bridgeOnly ? [] : rowFocus ?? (clov.open ? clov.message.focus ?? [] : [])),
    [bridgeOnly, rowFocus, clov.open, clov.message],
  );

  // Rings for a new message come on once its typing is under way.
  const [armed, setArmed] = React.useState(clov.turn);
  React.useEffect(() => {
    const timer = window.setTimeout(() => setArmed(clov.turn), RING_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [clov.turn]);
  const on = panelsShown && ids.length > 0 && (!!rowFocus || armed === clov.turn);

  const ringRefs = React.useRef<(HTMLDivElement | null)[]>([]);
  const lineRef = React.useRef<SVGGElement | null>(null);
  const radii = React.useRef(new Map<string, number>());
  React.useEffect(() => {
    radii.current = new Map(looks.map((l) => [l.id, l.r]));
  }, [looks]);

  const { onFrame, getRoot } = stage;
  React.useEffect(() => {
    return onFrame((live) => {
      const rings = ringsAt(live, ids, placed.pos, (id) => radii.current.get(id) ?? 0);
      ringRefs.current.forEach((el, i) => {
        const g = rings[i];
        if (!el) return;
        if (!g) {
          el.style.opacity = "0";
          return;
        }
        el.style.left = `${g.c.x.toFixed(1)}px`;
        el.style.top = `${g.c.y.toFixed(1)}px`;
        el.style.width = el.style.height = `${(2 * g.r).toFixed(1)}px`;
        el.style.margin = `${(-g.r).toFixed(1)}px 0 0 ${(-g.r).toFixed(1)}px`;
        el.style.transform = `rotate(${((live.t * 24 + i * 40) % 360).toFixed(1)}deg)`;
        el.style.opacity = on ? "1" : "0";
      });
      const group = lineRef.current;
      const root = getRoot();
      if (!group || !root) return;
      const org = on ? originOf(root, live.off) : null;
      const line = org ? lineTo(org, rings) : null;
      if (!org || !line) {
        group.style.opacity = "0";
        return;
      }
      group.style.opacity = cardOpen ? "0.15" : "0.9";
      (group.children[0] as SVGPathElement).setAttribute("d", line.d);
      (group.children[1] as SVGCircleElement).setAttribute("cx", line.end.x.toFixed(1));
      (group.children[1] as SVGCircleElement).setAttribute("cy", line.end.y.toFixed(1));
      (group.children[2] as SVGCircleElement).setAttribute("cx", String(org.x));
      (group.children[2] as SVGCircleElement).setAttribute("cy", org.y.toFixed(1));
    });
  }, [onFrame, getRoot, ids, placed, on, cardOpen]);

  return (
    <>
      <div aria-hidden="true" style={{ left: stage.off.x, top: stage.off.y }} className="pointer-events-none absolute h-[900px] w-[1440px]">
        {Array.from({ length: Math.min(MAX_RINGS, ids.length) }, (_, i) => (
          <div
            key={i}
            data-testid="graph-mode-ring"
            ref={(el) => {
              ringRefs.current[i] = el;
            }}
            className="absolute box-border rounded-full border-[1.8px] border-dashed border-brand-forest-bright opacity-0 shadow-[0_0_0_4px_color-mix(in_srgb,var(--sap-300)_22%,transparent),0_0_14px_4px_color-mix(in_srgb,var(--sap-300)_28%,transparent)] transition-opacity duration-[450ms]"
          />
        ))}
      </div>
      <svg aria-hidden="true" width="1440" height="900" style={{ left: stage.off.x, top: stage.off.y }} className="pointer-events-none absolute overflow-visible">
        <g ref={lineRef} data-testid="graph-mode-pointer-line" className="opacity-0 transition-opacity duration-[350ms]">
          <path d="M0,0" fill="none" strokeWidth="1.5" strokeDasharray="1 5" strokeLinecap="round" className="stroke-brand-forest-bright" />
          <circle r="3.5" className="fill-brand-forest-bright" />
          <circle r="3.5" strokeWidth="1.6" className="fill-bg-panel stroke-brand-forest-bright" />
        </g>
        <path
          ref={(el) => stage.bind.lasso(el)}
          data-testid="graph-mode-lasso"
          d="M0,0"
          strokeWidth="1.8"
          strokeDasharray="6 5"
          strokeLinejoin="round"
          className="fill-brand-forest-bright/7 stroke-brand-forest-bright opacity-0"
        />
      </svg>
    </>
  );
}
