/**
 * The page side of the dashboard ↔ Graph Mode transition (build spec "The
 * transition", U20, M37): what is read off the dashboard at the click, the
 * cards leaving and returning, and the dashboard's own drawing kept as a
 * layer that Graph Mode moves. The maths is `transition.ts`.
 *
 * Nothing here shows at rest. The cards move with the Web Animations API, so
 * the dashboard's markup and classes are exactly what they were; the drawing
 * is a copy of the dashboard's SVG, so frame 0 of Graph Mode is the graph as
 * it was drawn, not a second rendering of it.
 */
import { handOff, rememberHandOff, type HandOff } from "@/lib/graph/lastGraph";
import type { GraphFrame } from "@/lib/graph/graphFrame";
import {
  CARDS_EASE, CARDS_FADE_MS, CARDS_SLIDE_MS, CARDS_SLIDE_PX, PAGE_CHANGE_MS,
  fadeMs, fromGraphUnits, holdLink, linkEnds, linkNodes, parseView, toGraphUnits,
  type Box, type GraphView, type Mode,
} from "./transition";
import type { Pt } from "./camera";

const STAGE = '[data-testid="dashboard-stage"]';
const LANE = '[data-testid="dashboard-stage-graph"]';
const NODE = 'g[data-testid="graph-node"][data-node-id]';
/** The copy's nodes and links: renamed, so no selector for the live graph finds them. */
const COPY_NODE = "data-morph-node";
const COPY_LINK = "data-morph-link";

/** A hand-off older than this was not made by the click that brought us here. */
export const FRESH_MS = 4000;

const box = (r: DOMRect): Box => ({ left: r.left, top: r.top, width: r.width, height: r.height });
const windowSize = () => ({ w: window.innerWidth, h: window.innerHeight });

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/** The drawing's pan-and-zoom group. */
const worldOf = (svg: SVGSVGElement) => svg.querySelector<SVGGElement>(":scope > g[transform]");

/** The drawing's pan and zoom as the window sees it. */
function viewOf(svg: SVGSVGElement, at: Box): GraphView {
  const world = worldOf(svg);
  const m = world?.getScreenCTM?.();
  if (m && m.a) return { tx: m.e - at.left, ty: m.f - at.top, scale: m.a };
  return parseView(world?.getAttribute("transform"));
}

/** A node's drawn radius in the drawing's own units. */
function radiusOf(g: SVGGElement, view: GraphView): number {
  const dot = g.querySelector<SVGGraphicsElement>('[data-testid="graph-node-circle"]');
  if (!dot) return 0;
  const told = Number(dot.getAttribute("data-r") ?? dot.getAttribute("r"));
  if (Number.isFinite(told) && told > 0) return told;
  return dot.getBoundingClientRect().width / 2 / view.scale;
}

/**
 * Read the dashboard's graph as drawn, and keep a copy of the drawing.
 * Returns null when there is no graph to hand over (nothing drawn yet).
 */
export function readHandOff(
  stage: HTMLElement,
  state: { semester: string; node: string | null; q: string; colorMode: string },
): HandOff | null {
  const svg = stage.querySelector<SVGSVGElement>(`${LANE} svg`);
  if (!svg) return null;
  const at = box(svg.getBoundingClientRect());
  const view = viewOf(svg, at);
  const units: { id: string; x: number; y: number; r: number }[] = [];
  for (const g of svg.querySelectorAll<SVGGElement>(NODE)) {
    const id = g.dataset.nodeId;
    if (!id) continue;
    const place = parseView(g.getAttribute("transform"));
    units.push({ id, x: place.tx, y: place.ty, r: radiusOf(g, view) });
  }
  if (!units.length) return null;
  const byId = new Map(units.map((n) => [n.id, n]));
  const nodes = new Map(units.map((n) => {
    const c = fromGraphUnits(n, at, view);
    return [n.id, { x: c.x, y: c.y, r: n.r * view.scale }] as const;
  }));
  const num = (el: Element, name: string) => Number(el.getAttribute(name));
  const links = [...svg.querySelectorAll<SVGLineElement>('line[data-testid="graph-edge"]')].map((line) => {
    const e1 = { x: num(line, "x1"), y: num(line, "y1") };
    const e2 = { x: num(line, "x2"), y: num(line, "y2") };
    const pair = linkNodes(e1, e2, units);
    const a = pair && byId.get(pair[0]);
    const b = pair && byId.get(pair[1]);
    return pair && a && b ? holdLink(pair[0], pair[1], a, b, e1, e2) : null;
  });

  const drawing = svg.cloneNode(true) as SVGSVGElement;
  drawing.setAttribute("aria-hidden", "true");
  drawing.removeAttribute("role");
  drawing.removeAttribute("aria-label");
  drawing.querySelectorAll<SVGGElement>(NODE).forEach((g) => g.setAttribute(COPY_NODE, g.dataset.nodeId ?? ""));
  drawing.querySelectorAll('line[data-testid="graph-edge"]').forEach((l, i) => l.setAttribute(COPY_LINK, String(i)));
  drawing.querySelectorAll("[data-testid]").forEach((el) => el.removeAttribute("data-testid"));
  drawing.querySelectorAll("[data-node-id]").forEach((el) => el.removeAttribute("data-node-id"));

  // The graph's own state, in its own units, for the dashboard to reopen on.
  const frame: GraphFrame = {
    size: { width: num(svg, "width"), height: num(svg, "height") },
    view: parseView(worldOf(svg)?.getAttribute("transform")),
    places: new Map(units.map((n) => [n.id, { x: n.x, y: n.y }])),
  };

  const panelEl = stage.closest<HTMLElement>("[data-shell-panel]");
  return {
    at: performance.now(),
    window: windowSize(),
    ...state,
    drawing,
    svg: at,
    stage: box(stage.getBoundingClientRect()),
    panel: panelEl ? { ...box(panelEl.getBoundingClientRect()), radius: getComputedStyle(panelEl).borderRadius } : null,
    view,
    nodes,
    links,
    frame,
  };
}

/** The hand-off, when it was made by the click that just brought us here. */
export function freshHandOff(): HandOff | null {
  if (typeof window === "undefined") return null;
  const h = handOff();
  if (!h || performance.now() - h.at > FRESH_MS) return null;
  const now = windowSize();
  return Math.abs(now.w - h.window.w) < 1 && Math.abs(now.h - h.window.h) < 1 ? h : null;
}

// ── The dashboard's drawing, as a layer ─────────────────────────────────

const px = (n: number) => `${n}px`;

/**
 * The dashboard as it looked with its cards gone: its stage's background,
 * clipped by the shell's rounded panel, and the copy of its drawing, each
 * where it sat in the window. Built once per hand-off and reused.
 */
const layers = new WeakMap<HandOff, HTMLDivElement>();

export function dashboardLayer(h: HandOff): HTMLDivElement {
  const made = layers.get(h);
  if (made) return made;
  const root = document.createElement("div");
  root.setAttribute("aria-hidden", "true");
  Object.assign(root.style, { position: "absolute", left: "0", top: "0", width: "100%", height: "100%", pointerEvents: "none" });
  const clip = h.panel ?? { ...h.stage, radius: "0px" };
  const frame = document.createElement("div");
  Object.assign(frame.style, {
    position: "absolute", left: px(clip.left), top: px(clip.top), width: px(clip.width), height: px(clip.height),
    borderRadius: clip.radius, overflow: "hidden",
  });
  const ground = document.createElement("div");
  ground.dataset.morphGround = "";
  Object.assign(ground.style, {
    position: "absolute", left: px(h.stage.left - clip.left), top: px(h.stage.top - clip.top),
    width: px(h.stage.width), height: px(h.stage.height), background: "var(--surface-stage)",
  });
  const sheet = document.createElement("div");
  Object.assign(sheet.style, {
    position: "absolute", left: px(h.svg.left - clip.left), top: px(h.svg.top - clip.top),
    width: px(h.svg.width), height: px(h.svg.height),
  });
  sheet.appendChild(h.drawing);
  frame.append(ground, sheet);
  root.appendChild(frame);
  layers.set(h, root);
  return root;
}

export type Place = { x: number; y: number; grow: number };

type Parts = { nodes: Map<string, SVGGElement>; lines: (SVGLineElement | null)[]; fills: (Element | null)[] };
const parts = new WeakMap<HandOff, Parts>();

function partsOf(h: HandOff): Parts {
  const have = parts.get(h);
  if (have) return have;
  const nodes = new Map<string, SVGGElement>();
  h.drawing.querySelectorAll<SVGGElement>(`[${COPY_NODE}]`).forEach((g) => nodes.set(g.getAttribute(COPY_NODE) ?? "", g));
  const lines: (SVGLineElement | null)[] = h.links.map(() => null);
  h.drawing.querySelectorAll<SVGLineElement>(`[${COPY_LINK}]`).forEach((l) => {
    lines[Number(l.getAttribute(COPY_LINK))] = l;
  });
  // A link painted with a gradient: the gradient spans the same segment.
  const fills = lines.map((l) => {
    const ref = /url\(["']?#([^"')]+)/.exec(l?.getAttribute("stroke") ?? "");
    return ref ? h.drawing.querySelector(`[id="${ref[1].replace(/["\\]/g, "\\$&")}"]`) : null;
  });
  const made = { nodes, lines, fills };
  parts.set(h, made);
  return made;
}

/**
 * Put the copy's nodes at these window places (and sizes), with every link
 * still hanging between its two nodes. A node with no place stays where it
 * was drawn; `null` puts the whole drawing back as it was recorded.
 */
export function moveDrawing(h: HandOff, places: ReadonlyMap<string, Place> | null): void {
  const { nodes, lines, fills } = partsOf(h);
  const at = new Map<string, { p: Pt; grow: number }>();
  for (const [id, g] of nodes) {
    const rec = h.nodes.get(id);
    if (!rec) continue;
    const to = places?.get(id) ?? { x: rec.x, y: rec.y, grow: 1 };
    const p = toGraphUnits(to, h.svg, h.view);
    at.set(id, { p, grow: to.grow });
    const size = Math.abs(to.grow - 1) < 1e-4 ? "" : ` scale(${to.grow.toFixed(4)})`;
    g.setAttribute("transform", `translate(${p.x}, ${p.y})${size}`);
  }
  h.links.forEach((hold, i) => {
    const a = hold && at.get(hold.source);
    const b = hold && at.get(hold.target);
    if (!hold || !a || !b) return;
    const [e1, e2] = linkEnds(hold, a.p, b.p, a.grow, b.grow);
    for (const el of [lines[i], fills[i]]) {
      if (!el) continue;
      el.setAttribute("x1", String(e1.x));
      el.setAttribute("y1", String(e1.y));
      el.setAttribute("x2", String(e2.x));
      el.setAttribute("y2", String(e2.y));
    }
  });
}

// ── The cards and the shell's chrome ────────────────────────────────────

/** Everything on the dashboard's stage except the graph, plus an open concept card. */
function cardsOf(stage: HTMLElement): HTMLElement[] {
  const lane = stage.querySelector(LANE);
  const own = [...stage.children].filter((el): el is HTMLElement => el instanceof HTMLElement && el !== lane);
  return [...own, ...document.querySelectorAll<HTMLElement>('[data-testid="stage-concept-card"]')];
}

/** The side nav and the corner buttons: Graph Mode fills the window, so they go with the cards. */
function chromeOf(): HTMLElement[] {
  const shell = document.querySelector<HTMLElement>("[data-shell-frame]");
  if (!shell) return [];
  return [...shell.querySelectorAll<HTMLElement>('aside:not([data-shell-panel] aside), [data-testid="shell-corner-actions"]')];
}

const canAnimate = (el: HTMLElement) => typeof el.animate === "function";

function fade(el: HTMLElement, from: number, to: number, ms: number, hold: boolean): Animation | null {
  if (!canAnimate(el)) return null;
  return el.animate([{ opacity: from }, { opacity: to }], { duration: ms, easing: CARDS_EASE, fill: hold ? "forwards" : "none" });
}

function slide(el: HTMLElement, from: number, to: number, hold: boolean): Animation | null {
  if (!canAnimate(el)) return null;
  // Added to the card's own place: some are centred with a translate of their own.
  return el.animate([{ translate: `${from}px 0` }, { translate: `${to}px 0` }], { duration: CARDS_SLIDE_MS, easing: CARDS_EASE, fill: hold ? "forwards" : "none", composite: "add" });
}

/** The chrome's fades, held at 0 for as long as Graph Mode is up. */
let heldChrome: Animation[] = [];
/** The stage that was left, with its cards' held fades: the app may keep that
 *  page alive and show it again, so they are undone when the dashboard returns. */
let left: { stage: HTMLElement; holds: Animation[] } | null = null;

/** Bring the side nav and corner buttons back (at once, or with a fade). */
export function showChrome(ms = 0): void {
  const held = heldChrome;
  heldChrome = [];
  if (!held.length) return;
  if (ms > 0) for (const el of chromeOf()) fade(el, 0, 1, ms, false);
  for (const a of held) a.cancel();
}

function releaseLeft(): void {
  if (!left) return;
  left.stage.style.pointerEvents = "";
  for (const a of left.holds) a.cancel();
  left = null;
}

/**
 * The cards leave (the prototype's `.dash.off`): opacity over .35s and 28px
 * to the right over .45s. The graph does not move. Returns how long until
 * the page should change.
 */
export function leaveDashboard(stage: HTMLElement, mode: Mode): number {
  const ms = mode === "morph" ? CARDS_FADE_MS : fadeMs(mode);
  releaseLeft();
  showChrome();
  stage.style.pointerEvents = "none";
  const holds: Animation[] = [];
  for (const el of cardsOf(stage)) {
    const faded = fade(el, 1, 0, ms, true);
    const slid = mode === "morph" ? slide(el, 0, CARDS_SLIDE_PX, true) : null;
    for (const a of [faded, slid]) if (a) holds.push(a);
  }
  left = { stage, holds };
  heldChrome = chromeOf().flatMap((el) => fade(el, 1, 0, ms, true) ?? []);
  return mode === "morph" ? PAGE_CHANGE_MS : ms;
}

// ── Coming back ─────────────────────────────────────────────────────────

type Return = { mode: Mode; at: number; frame: GraphFrame | null };
let returning: Return | null = null;
let curtain: HTMLElement | null = null;
let giveUp: number | null = null;
let closing: number | null = null;

function dropCurtain(): void {
  curtain?.remove();
  curtain = null;
}

/** The dashboard never arrived (the student went somewhere else): undo. */
function armGiveUp(): void {
  if (giveUp !== null) window.clearTimeout(giveUp);
  giveUp = window.setTimeout(() => {
    giveUp = null;
    returning = null;
    dropCurtain();
    showChrome();
  }, FRESH_MS);
}

/**
 * Graph Mode is about to change the page back to the dashboard. After a
 * morph, the dashboard's drawing (back at its recorded places) stays up over
 * the stage until the dashboard has drawn its own graph under it.
 */
export function handBack(mode: Mode, h: HandOff | null): void {
  returning = { mode, at: performance.now(), frame: mode === "morph" ? (h?.frame ?? null) : null };
  dropCurtain();
  if (mode === "morph" && h) {
    moveDrawing(h, null);
    const layer = dashboardLayer(h);
    layer.style.opacity = "1";
    const host = document.createElement("div");
    host.dataset.graphModeCurtain = "";
    Object.assign(host.style, { position: "fixed", left: "0", top: "0", width: "100vw", height: "100dvh", zIndex: "40", pointerEvents: "none" });
    host.appendChild(layer);
    document.body.appendChild(host);
    curtain = host;
  }
  armGiveUp();
}

/**
 * While Exit is handing back to the dashboard after a morph, the dashboard
 * graph's frame at the click: the dashboard reopens its graph on it, so the
 * graph under the curtain is the one the morph lands on. Null on any other
 * visit, which plans and frames the graph as always.
 */
export function returnFrame(): GraphFrame | null {
  const ret = returning;
  return ret && performance.now() - ret.at <= FRESH_MS ? ret.frame : null;
}

/** Graph Mode is up (again): a close that was only a remount is forgotten. */
export function enteredGraphMode(): void {
  if (closing !== null) window.clearTimeout(closing);
  closing = null;
}

/** Graph Mode closed. Unless Exit is handing back to the dashboard, the shell
 *  returns at once (a link to another page, the browser's back button). */
export function leftGraphMode(): void {
  if (closing !== null) window.clearTimeout(closing);
  closing = window.setTimeout(() => {
    closing = null;
    if (!returning) showChrome();
  }, 0);
}

/**
 * The dashboard is on screen. When it was reached by Graph Mode's Exit, its
 * cards play the leave backwards once its graph is drawn; otherwise this
 * only undoes what the last leave held.
 */
export function arriveOnDashboard(stage: HTMLElement): (() => void) | undefined {
  const ret = returning;
  returning = null;
  if (giveUp !== null) window.clearTimeout(giveUp);
  giveUp = null;
  if (!ret || performance.now() - ret.at > FRESH_MS) {
    releaseLeft();
    dropCurtain();
    showChrome();
    return undefined;
  }
  const holds = cardsOf(stage).flatMap((el) => fade(el, 0, 0, 1, true) ?? []);
  releaseLeft();
  let raf = 0;
  let frames = 0;
  let waited = 0;
  let shown = false;
  const reveal = () => {
    shown = true;
    dropCurtain();
    const ms = ret.mode === "morph" ? CARDS_FADE_MS : fadeMs(ret.mode);
    // The stage's children again: the open concept's card may have mounted since.
    for (const el of cardsOf(stage)) {
      fade(el, 0, 1, ms, false);
      if (ret.mode === "morph") slide(el, CARDS_SLIDE_PX, 0, false);
    }
    for (const a of holds) a.cancel();
    showChrome(ms);
  };
  const wait = () => {
    const drawn = !!stage.querySelector(`${LANE} ${NODE}`);
    // Two frames after the graph is in the page, it has been painted.
    frames = drawn ? frames + 1 : 0;
    waited += 1;
    if (frames >= 2 || waited > 150) reveal();
    else raf = window.requestAnimationFrame(wait);
  };
  raf = window.requestAnimationFrame(wait);
  return () => {
    window.cancelAnimationFrame(raf);
    for (const a of holds) a.cancel();
    if (shown) return;
    // Taken down before the cards came back (a remount): the next arrival plays it.
    returning = ret;
    armGiveUp();
  };
}

/** The dashboard's Graph Mode button was pressed: record, and start leaving. */
export function startCrossing(
  from: HTMLElement,
  state: { semester: string; node: string | null; q: string; colorMode: string },
): number {
  const stage = from.closest<HTMLElement>(STAGE);
  if (!stage) return 0;
  const reduced = prefersReducedMotion();
  const h = reduced ? null : readHandOff(stage, state);
  rememberHandOff(h);
  return leaveDashboard(stage, reduced ? "reduced" : h ? "morph" : "fade");
}
