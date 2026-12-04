/**
 * The onboarding layer of a node-graph canvas: the camera zoom (rest 1x,
 * the screens 2.5x, outro 5.5x), the link fade as clusters form, and the
 * chapter clusters (a faint preview for the active chapter, 15 nodes growing
 * in per finished one).
 *
 * The clusters are one plant in the app's green, growing up the page's left
 * margin: the first chapter at the foot in the darkest green, each later one
 * above it and a shade lighter. A cluster is drawn like a course in the app's
 * graph: hand-drawn marks (graphPaint.ts), a larger node at its root and each
 * other node joined to the nearest one placed before it, so the links make a
 * tree instead of a web; its root is joined to the cluster below.
 *
 * The plant is laid out in the margin beside the widest screen, so no node or
 * link sits behind a heading, a card or a button. Where the page has no such
 * margin (a phone) it hugs the left edge and is drawn faint.
 *
 * Renderer-agnostic: OnboardingGraph draws its ambient scene and hands this
 * layer the camera and the chapter state.
 */

import { CHAPTERS } from "./flow";
import { fillNode, nodeRim, rampAt, tint, type GraphInk } from "./graphPaint";
import { uiScale } from "./uiScale";

export type GraphPhase = "idle" | "out" | "active" | "complete";
export type GraphZoom = "rest" | "active" | "outro";

export interface ChapterState {
  phase: GraphPhase;
  zoom: GraphZoom;
  activeChapter: number;
  completed: number[];
}

/** The zoom the screens are shown at: the plant is laid out for this one. */
const SCREENS_ZOOM = 2.5;
const ZOOM_TARGET: Record<GraphZoom, number> = { rest: 1, active: SCREENS_ZOOM, outro: 5.5 };
/** Opacity the scene's own (ambient) nodes and links settle at once onboarding starts. */
const AMBIENT_DIM = 0.525;

/** The flow's chapters: the plant's clusters, foot to tip. One each, however
 * many there are: the slots share the height between the mark and the foot
 * of the page, and the greens run darkest to lightest over them. */
const SLOTS = CHAPTERS.length;
const NODES = 15;
const PREVIEW_NODES = 8;
/** How strongly a cluster's nodes carry its green, as the app graph's mastery
 * tiers do (nodeStyle.ts TIER_OPACITY): most full, some lighter. */
const TIERS = [1, 1, 0.79, 0.79, 0.575];
/** A cluster's link: its green, most of the way to the page. */
const LINK_TINT = 0.32;
/** A cluster's root, in px at the screens' zoom: larger than any other node (NODE_RADIUS). */
const ROOT_RADIUS = 10.5;
/** The other nodes: this, up to this much more. A preview's nodes likewise. */
const NODE_RADIUS = [4.15, 4.5], PREVIEW_RADIUS = [2.5, 2.875];
/** A link's width, and how far a node bobs, in px at the screens' zoom. */
const LINK_WIDTH = 2.24, BOB = 11.25;

/** The widest screen's column (onboarding.css .ob-scroll--wide), before the UI scale. */
const WIDEST_COLUMN = 1080;
/** The strip the plant fills, in px: the margin, within these. */
const MIN_STRIP = 120, MAX_STRIP = 230;
/** Kept clear between the plant's node centres and the strip's two edges: room for a node's own size and the sway. */
const STRIP_PAD = 28;
/** The strip's half width the node sizes above are for; in a narrower one they shrink with it, to no less than this. */
const FULL_HALF = 62, MIN_SCALE = 0.6;
/** With no margin at all, how far in from the page's left edge the stem stands. */
const EDGE_AXIS = 12;
/** Under the mark at the top, and off the foot of the page. */
const TOP_INSET = 100, BOTTOM_INSET = 64;
/** How faint the plant is where there is no margin for it. */
const FAINT = 0.18;
/** The plant turns a little about its own stem, this far each way (radians). */
const SWAY = 0.2;
/** Perspective within the plant, in px at the screens' zoom. */
const FL = 2500;

interface Plot {
  /** The plant's stem: x of its axis. */
  axis: number;
  /** y of the foot of the lowest cluster's slot, and the height of a slot. */
  foot: number; pitch: number;
  /** A cluster's half extents, and how far its centre leans off the stem. */
  halfW: number; halfH: number; halfD: number; lean: number;
  /** The nodes' and links' size: 1 in a strip wide enough for them, smaller in a narrower one. */
  scale: number;
  /** 1 in a margin wide enough to hold the plant, down to FAINT with none. */
  presence: number;
}

const smooth = (x: number) => { const c = Math.max(0, Math.min(1, x)); return c * c * (3 - 2 * c); };
/** Which side of the stem a cluster leans to. */
const side = (slot: number) => (slot % 2 ? 1 : -1);
const slotOf = (chapter: number) => Math.max(0, Math.min(SLOTS - 1, chapter));

/** Where the plant goes on a page of this size. */
export function plantPlot(width: number, height: number): Plot {
  // The screens' own scale, so the margin is the real one.
  const ui = uiScale(width, height);
  const margin = Math.max(0, (width - WIDEST_COLUMN * ui) / 2);
  const strip = Math.max(MIN_STRIP, Math.min(MAX_STRIP, margin));
  const half = strip / 2 - STRIP_PAD;
  const top = TOP_INSET * ui, foot = height - BOTTOM_INSET * ui;
  const pitch = (foot - top) / SLOTS;
  return {
    axis: Math.max(EDGE_AXIS, Math.min(margin, 300) / 2),
    foot, pitch,
    halfW: half * 0.84, halfH: pitch * 0.62, halfD: half * 0.7, lean: half * 0.16,
    scale: Math.max(MIN_SCALE, Math.min(1, half / FULL_HALF)),
    presence: FAINT + (1 - FAINT) * smooth((margin - 50) / 80),
  };
}

/** A cluster's reach, for joining nodes up: as the plant is laid out at 1440 x 900. */
const NOMINAL = plantPlot(1440, 900);

interface ChapterNode {
  /** Its place in its cluster: each -1..1 of the cluster's half extents. */
  u: number; v: number; w: number;
  migDelay: number; migDur: number; stepIndex: number; radius: number; seed: number;
  birthTime: number; isPreview: boolean; dyingAt?: number;
  /** The outline (graphPaint.ts nodeRim) and the flat colours it and its link are drawn in. */
  rim: number[]; color: string; link: string;
  /** The node this one is joined to; none for the lowest root and for previews. */
  parent?: ChapterNode;
  /** Where the last frame drew it, for the link from its children. */
  sx: number; sy: number; shown: number;
}

/** Where a node comes to rest, on the nominal page: only to tell which nodes are near. */
function nominal(n: ChapterNode): [number, number, number] {
  const slot = slotOf(n.stepIndex);
  return [side(slot) * NOMINAL.lean + n.u * NOMINAL.halfW, -slot * NOMINAL.pitch + n.v * NOMINAL.halfH, n.w * NOMINAL.halfD];
}

/** The nearest of `placed` to where this node comes to rest. */
function nearest(n: ChapterNode, placed: ChapterNode[]): ChapterNode | undefined {
  const [x, y, z] = nominal(n);
  let best: ChapterNode | undefined;
  let bestD = Infinity;
  for (const o of placed) {
    const [ox, oy, oz] = nominal(o);
    const d = (ox - x) ** 2 + (oy - y) ** 2 + (oz - z) ** 2;
    if (d < bestD) { bestD = d; best = o; }
  }
  return best;
}

/** Deterministic per-(chapter, index) noise so clusters land the same way every time. */
const rnd = (si: number, idx: number) => {
  const s = Math.sin(si * 9301 + idx * 49297 + 233) * 10000003;
  return s - Math.floor(s);
};
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

export interface ChapterLayer {
  /**
   * Advance one frame. Returns the camera zoom, how far clusters have formed
   * (0..1), and the opacity for the scene's ambient nodes (1 at rest, dimmed
   * during onboarding so the chapter clusters and the UI read over them).
   * An infinite `dtF` is a still frame (reduced motion): everything is at rest
   * where it was heading, and what is born in it is drawn already grown.
   */
  step(nowMs: number, dtF: number, s: ChapterState): { zoom: number; clusterProgress: number; ambientAlpha: number };
  /** Draw the chapter clusters on a page centred at (cx, cy), turned with the scene's rotation. */
  draw(ctx: CanvasRenderingContext2D, nowMs: number, t: number, rot: number, cx: number, cy: number): void;
}

/** `ink` is the page's tokens (graphPaint.ts readGraphInk): the green family and the page colour. */
export function createChapterLayer(ink: Pick<GraphInk, "paper" | "greens">): ChapterLayer {
  let nodes: ChapterNode[] = [];
  let initSteps = new Set<number>();
  let doneSteps = new Set<number>();
  /** Each grown cluster's root, by its slot. */
  let roots = new Map<number, ChapterNode>();
  let zoom = 1;
  let clusterProgress = 0;
  let ambientAlpha = 1;

  /** A chapter's green: the family's darkest at the foot, its lightest at the tip. */
  const green = (chapter: number) => rampAt(ink.greens, slotOf(chapter) / (SLOTS - 1));

  return {
    step(nowMs, dtF, s) {
      // A still frame draws what it makes as already grown (and gone).
      const born = Number.isFinite(dtF) ? nowMs : -1e9;
      if (s.phase === "idle") {
        // Not started (or reset): drop the clusters so a replay starts clean.
        nodes = []; initSteps = new Set(); doneSteps = new Set(); roots = new Map();
      }
      if (s.phase === "active" && !initSteps.has(s.activeChapter)) {
        const asi = s.activeChapter;
        initSteps.add(asi);
        const color = green(asi);
        for (let k = 0; k < PREVIEW_NODES; k++) {
          nodes.push({
            u: (rnd(asi, k * 4) - 0.5) * 0.9, v: (rnd(asi, k * 4 + 1) - 0.5) * 0.6, w: (rnd(asi, k * 4 + 2) - 0.5) * 0.9,
            migDelay: k * 60, migDur: 450, stepIndex: asi,
            radius: PREVIEW_RADIUS[0] + rnd(asi, k * 4 + 3) * PREVIEW_RADIUS[1], seed: rnd(asi, k * 4 + 2) * 100, birthTime: born, isPreview: true,
            rim: nodeRim(`preview:${asi}:${k}`), color, link: color, sx: 0, sy: 0, shown: 0,
          });
        }
      }
      if (s.phase === "active" || s.phase === "complete") {
        for (const si of s.completed) {
          if (doneSteps.has(si)) continue;
          doneSteps.add(si);
          nodes.forEach(n => { if (n.stepIndex === si && n.isPreview) n.dyingAt = born; });
          const color = green(si);
          const link = tint(color, ink.paper, LINK_TINT);
          const cluster: ChapterNode[] = [];
          for (let k = 0; k < NODES; k++) {
            // The first node is the cluster's root: at its centre, and larger.
            const root = k === 0;
            const spread = root ? 0.5 : 2;
            const n: ChapterNode = {
              u: (rnd(si, k * 4) - 0.5) * spread, v: (rnd(si, k * 4 + 1) - 0.5) * spread, w: (rnd(si, k * 4 + 2) - 0.5) * spread,
              migDelay: k * 50, migDur: 580 + rnd(si, k * 4 + 13) * 160, stepIndex: si,
              radius: root ? ROOT_RADIUS : NODE_RADIUS[0] + rnd(si, k * 4 + 3) * NODE_RADIUS[1], seed: rnd(si, k * 4 + 2) * 100, birthTime: born, isPreview: false,
              rim: nodeRim(`chapter:${si}:${k}`),
              color: root ? color : tint(color, ink.paper, TIERS[Math.floor(rnd(si, k * 4 + 14) * TIERS.length)]),
              link, sx: 0, sy: 0, shown: 0,
            };
            n.parent = nearest(n, cluster);
            cluster.push(n);
          }
          // One plant: this cluster's root grows from the one below, and the
          // one above (if it came first) from this.
          const slot = slotOf(si);
          cluster[0].parent = nearest(cluster[0], nodes.filter(n => !n.isPreview && slotOf(n.stepIndex) === slot - 1));
          const above = roots.get(slot + 1);
          if (above && !above.parent) above.parent = nearest(above, cluster);
          roots.set(slot, cluster[0]);
          nodes.push(...cluster);
        }
      }
      nodes = nodes.filter(n => !(n.dyingAt !== undefined && nowMs - n.dyingAt > 500));
      zoom += (ZOOM_TARGET[s.zoom] - zoom) * (1 - Math.pow(0.975, dtF));
      clusterProgress = s.zoom !== "rest"
        ? Math.min(1, clusterProgress + 0.01 * dtF)
        : Math.max(0, clusterProgress - 0.015 * dtF);
      const dimTarget = s.phase === "idle" ? 1 : AMBIENT_DIM;
      ambientAlpha += (dimTarget - ambientAlpha) * (1 - Math.pow(0.96, dtF));
      return { zoom, clusterProgress, ambientAlpha };
    },

    draw(ctx, nowMs, t, rot, cx, cy) {
      // The plant forms as the camera reaches the screens: none of it shows at rest.
      if (nodes.length === 0 || clusterProgress < 0.005) return;
      const plot = plantPlot(cx * 2, cy * 2);
      const layerAlpha = plot.presence * clusterProgress;
      // The camera pushes in on the page's centre; the plant is laid out for the screens' zoom.
      const k = zoom / SCREENS_ZOOM;
      const turn = SWAY * Math.sin(rot * 4);
      const cos = Math.cos(turn), sin = Math.sin(turn);
      for (const n of nodes) n.shown = 0;
      const proj = nodes.flatMap(n => {
        const elapsed = nowMs - n.birthTime;
        const rawMigP = (elapsed - n.migDelay) / n.migDur;
        if (rawMigP < 0) return [];
        const migP = Math.min(1, rawMigP), em = ease(migP);
        const arrP = Math.min(1, Math.max(0, (elapsed - n.migDelay - n.migDur) / 400));
        const popScale = migP < 1 ? 0.4 + 0.6 * migP : 1.0 + Math.sin(arrP * Math.PI) * 0.12;
        const dying = n.dyingAt !== undefined ? 1.0 - ease(Math.min(1, (nowMs - n.dyingAt) / 350)) : 1.0;
        const alpha = (migP < 1 ? em : 1.0) * dying;
        if (alpha < 0.005) return [];
        const slot = slotOf(n.stepIndex);
        // A node grows out of the slot below its own (the lowest, out of the foot of the page).
        const grow = n.isPreview ? 0 : 1 - em;
        const lx = (side(slot) * plot.lean + n.u * plot.halfW) * (1 - grow) + side(slot - 1) * plot.lean * grow;
        const ly = n.v * plot.halfH * (1 - grow) + plot.pitch * grow + Math.sin(t * 0.4 + n.seed) * BOB * plot.scale * migP;
        const lz = n.w * plot.halfD * (1 - grow);
        const rx = lx * cos - lz * sin;
        const rz = lz * cos + lx * sin;
        const sc = FL / (FL + rz);
        n.sx = cx + (plot.axis - cx + rx * sc) * k;
        n.sy = cy + (plot.foot - (slot + 0.5) * plot.pitch - cy + ly * sc) * k;
        // A link grows out of a node once it has landed.
        n.shown = arrP * alpha;
        return [{ x: n.sx, y: n.sy, z: rz, sc: sc * k, n, alpha, popScale }];
      }).sort((a, b) => b.z - a.z);

      // Links first, so every node sits on top of the ends of its own.
      ctx.lineCap = "round";
      for (const p of proj) {
        const parent = p.n.parent;
        if (!parent) continue;
        const a = layerAlpha * Math.min(p.n.shown, parent.shown);
        if (a < 0.004) continue;
        ctx.globalAlpha = a;
        ctx.strokeStyle = p.n.link;
        ctx.lineWidth = Math.max(1, LINK_WIDTH * plot.scale * p.sc);
        ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(parent.sx, parent.sy); ctx.stroke();
      }
      for (const p of proj) {
        const breathe = 0.95 + 0.05 * Math.sin(t * 0.6 + p.n.seed);
        const r = Math.max(0.1, p.n.radius * plot.scale * p.sc * breathe * p.popScale);
        // A preview is a faint, slow twinkle of the cluster to come.
        ctx.globalAlpha = layerAlpha * (p.n.isPreview ? (0.27 + 0.14 * Math.sin(t * 2.1 + p.n.seed)) * p.alpha : p.alpha);
        ctx.fillStyle = p.n.color;
        fillNode(ctx, p.n.rim, p.x, p.y, r);
      }
      ctx.globalAlpha = 1;
    },
  };
}
