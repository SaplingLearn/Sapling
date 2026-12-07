/**
 * How onboarding's canvas draws a node: the app graph's hand-drawn mark
 * (lib/graph/blobShape, the outline KnowledgeGraph2D draws in SVG) in one
 * flat colour, on a 2D canvas. The colours start from the page's own tokens:
 * the ambient field in paper neutrals, each with a trace of one of the app
 * graph's course colours, and the chapter clusters in the app's green.
 */
import { blobProfile, rimFactor } from "@/lib/graph/blobShape";
import { COURSE_PALETTE } from "@/lib/data";

/** Points around an outline. The marks are small, so few are needed. */
const SAMPLES = 12;
const COS = Array.from({ length: SAMPLES }, (_, i) => Math.cos((i / SAMPLES) * Math.PI * 2));
const SIN = Array.from({ length: SAMPLES }, (_, i) => Math.sin((i / SAMPLES) * Math.PI * 2));
/**
 * How far an outline leaves its circle, as a share of the radius. A little
 * more than the app graph gives its smallest marks: these are drawn smaller
 * still, and less would read as plain dots.
 */
const WOBBLE = 0.15;
/** Under this radius the wobble is less than a pixel: a dot is the same mark. */
const DOT_BELOW = 2.5;

/** A node's outline: its radius in each sampled direction, as a multiple of
 * the nominal radius. Fixed by `key`, so a node keeps its shape. */
export function nodeRim(key: string): number[] {
  const profile = blobProfile(`onboarding:${key}`, WOBBLE);
  return COS.map((_, i) => rimFactor(profile, (i / SAMPLES) * Math.PI * 2));
}

/** Fill one hand-drawn mark of radius `r` at (x, y) in the current fill style. */
export function fillNode(ctx: CanvasRenderingContext2D, rim: readonly number[], x: number, y: number, r: number): void {
  ctx.beginPath();
  if (r < DOT_BELOW) {
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  // A closed curve with the outline's points as its controls, passing through
  // the midpoint of each pair: smooth all the way round, with no seam.
  const last = SAMPLES - 1;
  let px = x + r * rim[last] * COS[last];
  let py = y + r * rim[last] * SIN[last];
  let cx = x + r * rim[0] * COS[0];
  let cy = y + r * rim[0] * SIN[0];
  ctx.moveTo((px + cx) / 2, (py + cy) / 2);
  for (let i = 0; i < SAMPLES; i++) {
    const n = (i + 1) % SAMPLES;
    px = cx; py = cy;
    cx = x + r * rim[n] * COS[n];
    cy = y + r * rim[n] * SIN[n];
    ctx.quadraticCurveTo(px, py, (px + cx) / 2, (py + cy) / 2);
  }
  ctx.fill();
}

function channels(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  const v = m ? parseInt(m[1], 16) : 0;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

/**
 * `color` at `strength` (0..1) over `paper`, as one opaque colour. The app
 * graph shows a concept's mastery as its mark's opacity; here the lighter
 * marks are mixed toward the page instead, so a link passing under one never
 * shows through it.
 */
export function tint(color: string, paper: string, strength: number): string {
  const c = channels(color), p = channels(paper);
  const mix = (i: number) => Math.round(p[i] + (c[i] - p[i]) * strength);
  return `rgb(${mix(0)},${mix(1)},${mix(2)})`;
}

/** The colour `t` (0..1) of the way from `from` to `to`: a hex, so it can be mixed again. */
export function mix(from: string, to: string, t: number): string {
  const a = channels(from), b = channels(to);
  const hex = (k: number) => Math.round(a[k] + (b[k] - a[k]) * t).toString(16).padStart(2, "0");
  return `#${hex(0)}${hex(1)}${hex(2)}`;
}

/** The colour `pos` (0..1) of the way along `ramp`, mixed from the two stops it falls between. */
export function rampAt(ramp: readonly string[], pos: number): string {
  const at = Math.max(0, Math.min(1, pos)) * (ramp.length - 1);
  const i = Math.min(ramp.length - 2, Math.floor(at));
  return i < 0 ? ramp[0] : mix(ramp[i], ramp[i + 1], at - i);
}

/**
 * The first six of the app graph's course colours. The ambient field carries
 * a trace of them, so the page is not all one grey; nothing here is drawn in
 * one outright.
 */
const COURSE_TINTS = COURSE_PALETTE.slice(0, 6);
/**
 * How much of its course colour an ambient node carries; the rest is its
 * paper neutral. Two parts in seven: drawn at the ambient field's opacity
 * (chapterLayer.ts AMBIENT_DIM), a node then shows its course colour at half
 * the strength of a full pastel at 0.3, and its neutral at half of what it
 * shows alone at 0.75.
 */
export const COURSE_TRACE = 2 / 7;

/** Which of `list` a 0..1 pick lands on. */
const pickFrom = (list: readonly string[], at: number) => list[Math.min(list.length - 1, Math.floor(at * list.length))];

/**
 * An ambient node's colour: a paper neutral (`shade` picks which, 0..1) with a
 * trace of the colour `trace` indexes in `ink.traces`. A hint node is the
 * app's soft green with a trace of the palette's own green.
 */
export function ambientColor(ink: GraphInk, n: { trace: number; shade: number; hint: boolean }): string {
  if (n.hint) return mix(pickFrom(ink.hint, n.shade), ink.traces[0], COURSE_TRACE);
  return mix(pickFrom(ink.quiet, n.shade), ink.traces[n.trace] ?? ink.traces[0], COURSE_TRACE);
}

/** The page's tokens the canvas paints with, read once from the canvas. */
export interface GraphInk {
  /** The page colour the lighter marks are mixed toward. */
  paper: string;
  /** Links between ambient nodes: a hairline a little off the page. */
  line: string;
  /** Ambient nodes' base: paper neutrals a step or two off the page. */
  quiet: readonly string[];
  /** The base of the few ambient nodes that carry a hint of the app's soft green. */
  hint: readonly string[];
  /** What an ambient node carries a trace of: the six course colours, then two page neutrals. */
  traces: readonly string[];
  /** The app's green, darkest first: the one family every chapter cluster is drawn in. */
  greens: readonly string[];
}

export function readGraphInk(el: Element): GraphInk {
  const css = getComputedStyle(el);
  // Mixed channel by channel (tint), so anything but a plain hex falls back.
  const token = (name: string, fallback: string) => {
    const value = css.getPropertyValue(name).trim();
    return /^#[0-9a-f]{6}$/i.test(value) ? value : fallback;
  };
  const paper = token("--bg", "#faf8f3");
  const ink200 = token("--ink-200", "#ddd6c6");
  const ink300 = token("--ink-300", "#b9b1a0");
  return {
    paper,
    line: mix(mix(paper, ink300, 0.5), token("--ink-400", "#8a8372"), 0.24),
    quiet: [mix(paper, ink200, 0.95), mix(paper, ink200, 0.7), mix(paper, ink300, 0.5)],
    hint: [mix(paper, token("--sap-200", "#c5d7b2"), 0.6), token("--sap-100", "#e1ecd7")],
    traces: [...COURSE_TINTS, ink300, ink200],
    greens: [
      token("--brand-forest", "#445D22"), token("--sap-600", "#49671d"), token("--sap-500", "#60842c"),
      token("--sap-400", "#7ea055"), token("--sap-300", "#a1bc83"),
    ],
  };
}
