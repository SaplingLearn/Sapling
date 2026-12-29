/**
 * The Graph block's function plotter, as SVG. The chart kinds are `charts.ts`.
 *
 * Ported from `designs/notes-graph.js`. The expression parser, the view
 * model, the tick choice and every drawing rule are the handoff's; what
 * changed is that this file renders and nothing else — the DOM wiring
 * (dragging a curve, dragging a bar, zoom) lives in `useNoteGraphs`, so the
 * maths can be tested on its own.
 */

/**
 * A graph's height, and its width where the page cannot say. On the page it is
 * drawn as wide as it is shown and always this tall, so nothing in it changes
 * size when its place gets wider or narrower.
 */
export const W = 720;
export const H = 420;

/**
 * The series colours, in the order a new expression takes them. Tokens, not
 * values: SVG paint takes `var()`, and an export writes the values out
 * beside the drawing (`tokenValues` in ./tokens).
 */
export const PALETTE = [
  "var(--brand-forest)", "var(--c-sky)", "var(--c-rust)",
  "var(--c-plum)", "var(--c-rose)", "var(--c-teal)",
];

/**
 * The colour a new expression takes: the first one no row wears. A note saved
 * before the palette was tokens holds the old values, which were handed out
 * in this same order, so such a row counts as wearing its position's colour.
 */
export function nextColor(used: (string | undefined)[]): string {
  const worn = used.map((c, i) => (c && PALETTE.includes(c) ? c : PALETTE[i % PALETTE.length]));
  return PALETTE.find(p => !worn.includes(p)) ?? PALETTE[used.length % PALETTE.length];
}

/** The functions and constants an expression may use. */
const F: Record<string, number | ((...a: number[]) => number)> = {
  sin: Math.sin, cos: Math.cos, tan: Math.tan,
  asin: Math.asin, acos: Math.acos, atan: Math.atan,
  sqrt: Math.sqrt, abs: Math.abs, log: Math.log10, ln: Math.log, exp: Math.exp,
  floor: Math.floor, ceil: Math.ceil, round: Math.round, min: Math.min, max: Math.max,
  pi: Math.PI, e: Math.E,
};
const NAMES = Object.keys(F);

export function esc(s: unknown): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
}

/** A number as an axis label: short, with a real minus sign. */
export function fmt(n: number): string {
  if (!Number.isFinite(n)) return "–";
  const a = Math.abs(n);
  const v = a >= 1000 || (a < 0.01 && a > 0) ? n.toPrecision(3) : String(+n.toFixed(3));
  return v.replace("-", "−");
}

const num = (v: number) => String(+(+v).toFixed(3));

const SUP: Record<string, string> = {
  0: "⁰", 1: "¹", 2: "²", 3: "³", 4: "⁴", 5: "⁵", 6: "⁶", 7: "⁷", 8: "⁸", 9: "⁹", "-": "⁻",
};

/** `x^2 - 2*x` as `x² − 2·x`, for the legend. */
export function pretty(t: string): string {
  return String(t)
    .replace(/\^(-?\d+)/g, (_, d: string) => d.split("").map(c => SUP[c]).join(""))
    .replace(/\s*\*\s*/g, "·")
    .replace(/-/g, "−");
}

/** The nearest 1, 2, 5 or 10 × a power of ten — what an axis steps by. */
export function nice(raw: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const m = raw / p;
  return (m < 1.5 ? 1 : m < 3.5 ? 2 : m < 7.5 ? 5 : 10) * p;
}

/**
 * Rewrite what a student types into something JavaScript evaluates: `2x`
 * becomes `2*x`, `^` becomes `**`, `π` becomes `pi`, and a run of letters that
 * is not a known function is split into a product (`xy` → `x*y`).
 */
function prep(src: string): string {
  let s = String(src).trim()
    .replace(/−/g, "-").replace(/·|×/g, "*").replace(/π/g, "pi").replace(/\^/g, "**");
  s = s.replace(/[a-zA-Z]+/g, w => (NAMES.includes(w) ? w : w.split("").join("*")));
  s = s.replace(/(\d|\.)\s*([a-zA-Z(])/g, "$1*$2")
    .replace(/\)\s*([a-zA-Z0-9(])/g, ")*$1")
    .replace(/(^|[^a-zA-Z_])([a-zA-Z])\s*\(/g,
      (m, p: string, l: string) => (NAMES.includes(l) ? m : `${p}${l}*(`));
  return s;
}

/** The single letters in an expression that are parameters, not `x` or `e`. */
function paramsOf(s: string): string[] {
  return [...new Set((s.match(/[a-zA-Z]+/g) || []).filter(w => w.length === 1 && !"xye".includes(w)))]
    .sort();
}

export type CompiledKind = "fn" | "pt" | "vx" | "empty" | "err";

export interface Compiled {
  kind: CompiledKind;
  params: string[];
  /** `fn`: y of x. `pt`: the point. `vx`: the x of a vertical line. */
  fn?: (x: number, p: Record<string, number>) => number;
  point?: (p: Record<string, number>) => [number, number];
  vx?: (p: Record<string, number>) => number;
}

/**
 * Compile one expression row. Three shapes are understood: `(a, b)` is a
 * point, `x = …` is a vertical line, and anything else is `y = f(x)`.
 * A failure is `kind: "err"` — the row turns red, nothing throws.
 */
export function compile(src: string): Compiled {
  let s = String(src || "").trim();
  if (!s) return { kind: "empty", params: [] };
  try {
    const pt = s.match(/^\(\s*([^,]+),\s*([^)]+)\)$/);
    if (pt) {
      const a = prep(pt[1]);
      const b = prep(pt[2]);
      const ps = paramsOf(`${a} ${b}`);
      const fa = new Function("F", ...ps, `with(F){return (${a});}`) as (...x: unknown[]) => number;
      const fb = new Function("F", ...ps, `with(F){return (${b});}`) as (...x: unknown[]) => number;
      return {
        kind: "pt", params: ps,
        point: p => [fa(F, ...ps.map(k => p[k])), fb(F, ...ps.map(k => p[k]))],
      };
    }

    const vx = s.match(/^x\s*=\s*(.+)$/);
    if (vx) {
      const a = prep(vx[1]);
      const ps = paramsOf(a);
      const fa = new Function("F", ...ps, `with(F){return (${a});}`) as (...x: unknown[]) => number;
      return { kind: "vx", params: ps, vx: p => fa(F, ...ps.map(k => p[k])) };
    }

    s = s.replace(/^(y|f\s*\(\s*x\s*\))\s*=\s*/, "");
    const e = prep(s);
    const ps = paramsOf(e);
    const f = new Function("F", ...ps, "x", `with(F){return (${e});}`) as (...x: unknown[]) => number;
    // Probe once so a syntactically valid but unevaluable expression fails here.
    const probe: Record<string, number> = {};
    ps.forEach(p => { probe[p] = 1; });
    f(F, ...ps.map(k => probe[k]), 0.5);
    return { kind: "fn", params: ps, fn: (x, p) => f(F, ...ps.map(k => p[k]), x) };
  } catch {
    return { kind: "err", params: [] };
  }
}

/**
 * Shift `y = f(x)` by (h, k) and write it back as readable text — how dragging
 * a curve edits the expression that produced it.
 */
export function compose(base: string, h: number, k: number): string {
  let s = String(base).trim().replace(/^(y|f\s*\(\s*x\s*\))\s*=\s*/, "");
  if (!h && !k) return s;
  if (h) {
    s = s.replace(/[a-zA-Z]+/g, w => (NAMES.includes(w)
      ? w
      : w.split("").map(c => (c === "x"
        ? `(x ${h > 0 ? "-" : "+"} ${num(Math.abs(h))})`
        : c)).join("")))
      .replace(/\(\((x [+-] [\d.]+)\)\)/g, "($1)");
  }
  if (k) s = `${s} ${k > 0 ? "+" : "-"} ${num(Math.abs(k))}`;
  return s;
}

/** The plot's window: the world point at its centre, and world-units per pixel. */
export interface View { cx: number; cy: number; s: number }

export const DEFAULT_VIEW: View = { cx: 0, cy: 0, s: 20 / W };

export function parseView(raw: string | null | undefined): View {
  const [cx, cy, s] = String(raw || "0,0,0.0278").split(",").map(Number);
  return {
    cx: Number.isFinite(cx) ? cx : 0,
    cy: Number.isFinite(cy) ? cy : 0,
    s: Number.isFinite(s) && s > 0 ? s : DEFAULT_VIEW.s,
  };
}

export const viewAttr = (v: View) => `${v.cx},${v.cy},${v.s}`;

/** Zoom by `factor` about the pixel (px, py), keeping that point still. */
export function zoomView(v: View, factor: number, px: number, py: number, width = W): View {
  const x = v.cx + (px - width / 2) * v.s;
  const y = v.cy - (py - H / 2) * v.s;
  const s = Math.min(50, Math.max(1e-4, v.s * factor));
  return { cx: x - (px - width / 2) * s, cy: y + (py - H / 2) * s, s };
}

export interface PlotRow {
  /** What the student typed. */
  src: string;
  color: string;
  /** Pan offsets applied by dragging, so the base expression is not lost. */
  h?: number;
  k?: number;
}

export interface PlotModel {
  /** Pixel → world, and back. */
  X: (px: number) => number;
  Y: (py: number) => number;
  /** The axis step the grid is drawn at — what a drag snaps to. */
  step: number;
}

/** A trace readout: the pointer's pixel position, for the nearest-curve dot. */
export interface Trace { px: number; py: number }

/**
 * Draw the function plot. Returns the SVG body (no `<svg>` wrapper) and the
 * model the pointer handlers need to turn pixels back into world units.
 */
export function renderPlot(
  rows: PlotRow[], view: View, params: Record<string, number>, trace?: Trace, width = W,
): { svg: string; model: PlotModel } {
  const X = (px: number) => view.cx + (px - width / 2) * view.s;
  const Y = (py: number) => view.cy - (py - H / 2) * view.s;
  const PX = (x: number) => width / 2 + (x - view.cx) / view.s;
  const PY = (y: number) => H / 2 - (y - view.cy) / view.s;

  const step = nice(80 * view.s);
  const minorDiv = Math.round(step / Math.pow(10, Math.floor(Math.log10(step)))) === 2 ? 4 : 5;
  const minor = step / minorDiv;

  let g = "";
  for (let x = Math.ceil(X(0) / minor) * minor; x <= X(width); x += minor) {
    g += `<line x1="${PX(x).toFixed(1)}" y1="0" x2="${PX(x).toFixed(1)}" y2="${H}" stroke="var(--ink-50)"/>`;
  }
  for (let y = Math.ceil(Y(H) / minor) * minor; y <= Y(0); y += minor) {
    g += `<line x1="0" y1="${PY(y).toFixed(1)}" x2="${width}" y2="${PY(y).toFixed(1)}" stroke="var(--ink-50)"/>`;
  }

  // The axes stay on screen when the origin is panned off it, so the numbers
  // always have something to hang from.
  const ax = Math.min(H - 6, Math.max(14, PY(0)));
  const ay = Math.min(width - 6, Math.max(6, PX(0)));

  for (let x = Math.ceil(X(0) / step) * step; x <= X(width); x += step) {
    const px = PX(x);
    g += `<line x1="${px.toFixed(1)}" y1="0" x2="${px.toFixed(1)}" y2="${H}" stroke="var(--ink-200)"/>`;
    if (Math.abs(x) > step / 2) {
      const ty = ax + 15 > H - 4 ? ax - 6 : ax + 15;
      g += `<text x="${px.toFixed(1)}" y="${ty.toFixed(1)}" text-anchor="middle" `
        + `class="pl-num">${fmt(+x.toPrecision(10))}</text>`;
    }
  }
  for (let y = Math.ceil(Y(H) / step) * step; y <= Y(0); y += step) {
    const py = PY(y);
    g += `<line x1="0" y1="${py.toFixed(1)}" x2="${width}" y2="${py.toFixed(1)}" stroke="var(--ink-200)"/>`;
    if (Math.abs(y) > step / 2) {
      const left = ay - 6 < 20;
      g += `<text x="${(left ? ay + 6 : ay - 6).toFixed(1)}" y="${(py + 4).toFixed(1)}" `
        + `text-anchor="${left ? "start" : "end"}" class="pl-num">${fmt(+y.toPrecision(10))}</text>`;
    }
  }
  g += `<line x1="0" y1="${PY(0).toFixed(1)}" x2="${width}" y2="${PY(0).toFixed(1)}" `
    + 'stroke="var(--text-muted)" stroke-width="1.2"/>'
    + `<line x1="${PX(0).toFixed(1)}" y1="0" x2="${PX(0).toFixed(1)}" y2="${H}" `
    + 'stroke="var(--text-muted)" stroke-width="1.2"/>';

  const compiled = rows.map(r => ({ ...r, ...compile(r.src) }));
  let points = "";
  compiled.forEach((r, i) => {
    try {
      if (r.kind === "fn" && r.fn) {
        let d = "";
        let prev: number | null = null;
        for (let px = -2; px <= width + 2; px += 1.5) {
          const y = r.fn(X(px), params);
          const py = PY(y);
          // A jump bigger than the canvas is an asymptote, not a line: break.
          if (!Number.isFinite(py) || Math.abs(py) > H * 8) { prev = null; continue; }
          d += (prev === null || Math.abs(py - prev) > H * 1.5 ? "M" : "L")
            + `${px.toFixed(1)},${py.toFixed(1)}`;
          prev = py;
        }
        g += `<g class="pl-fg"><path class="pl-vis" d="${d}" stroke="${esc(r.color)}"/>`
          + `<path class="pl-hit" data-r="${i}" d="${d}"/></g>`;
      } else if (r.kind === "vx" && r.vx) {
        const px = PX(r.vx(params));
        if (Number.isFinite(px)) {
          const d = `M${px.toFixed(1)},0V${H}`;
          g += `<g class="pl-fg"><path class="pl-vis" d="${d}" stroke="${esc(r.color)}"/>`
            + `<path class="pl-hit pl-hit-x" data-r="${i}" d="${d}"/></g>`;
        }
      } else if (r.kind === "pt" && r.point) {
        const [x, y] = r.point(params);
        if (Number.isFinite(x) && Number.isFinite(y)) {
          // A point with no parameters can be dragged; one driven by a slider cannot.
          points += `<circle class="pl-pt${r.params.length ? "" : " pl-drag"}" data-r="${i}" `
            + `cx="${PX(x).toFixed(1)}" cy="${PY(y).toFixed(1)}" r="6" fill="${esc(r.color)}"/>`
            + `<text x="${(PX(x) + 11).toFixed(1)}" y="${(PY(y) - 11).toFixed(1)}" `
            + `class="pl-lab">(${fmt(x)}, ${fmt(y)})</text>`;
        }
      }
    } catch { /* one bad row never stops the others */ }
  });
  g += points;

  if (trace) {
    let best: { d: number; x: number; y: number; px: number; py: number; c: string } | null = null;
    const x = X(trace.px);
    compiled.forEach(r => {
      if (r.kind !== "fn" || !r.fn) return;
      let y: number;
      try { y = r.fn(x, params); } catch { return; }
      const py = PY(y);
      if (!Number.isFinite(py)) return;
      const d = Math.abs(py - trace.py);
      if (d < 36 && (!best || d < best.d)) best = { d, x, y, px: trace.px, py, c: r.color };
    });
    if (best) {
      const b = best as { x: number; y: number; px: number; py: number; c: string };
      const t = `(${fmt(b.x)}, ${fmt(b.y)})`;
      const tw = t.length * 7.6 + 16;
      const tx = Math.min(width - tw - 4, b.px + 12);
      const ty = Math.max(4, b.py - 34);
      g += `<g class="pl-trace"><circle cx="${b.px.toFixed(1)}" cy="${b.py.toFixed(1)}" r="5" fill="var(--bg-panel)" `
        + `stroke="${esc(b.c)}" stroke-width="2.5" pointer-events="none"/>`
        + `<g pointer-events="none"><rect x="${tx.toFixed(1)}" y="${ty.toFixed(1)}" `
        + `width="${tw.toFixed(1)}" height="24" rx="6" fill="var(--ink-800)" opacity="0.88"/>`
        + `<text x="${(tx + 8).toFixed(1)}" y="${(ty + 16).toFixed(1)}" class="pl-tip">${t}</text></g></g>`;
    }
  }

  return { svg: g, model: { X, Y, step } };
}

/** The legend shown under a finalized function plot. */
export function renderLegend(rows: PlotRow[], params: Record<string, number>): string {
  const live = rows.map(r => ({ ...r, ...compile(r.src) }))
    .filter(r => r.kind !== "empty" && r.kind !== "err");
  const names = Object.keys(params);
  return live.map(r => {
    const label = r.kind === "fn" && !/^\s*(y|f\s*\(\s*x\s*\))\s*=/.test(r.src)
      ? `y = ${r.src}`
      : r.src;
    return `<span class="pl-li"><span class="pl-dot" style="background:${esc(r.color)}"></span>`
      + `${esc(pretty(label))}</span>`;
  }).join("")
    + (names.length
      ? `<span class="pl-li pl-pv">${names.map(p => `${esc(p)} = ${fmt(params[p])}`).join(", ")}</span>`
      : "");
}

/** Snap a dragged value to a tenth of the axis step, as the prototype does. */
export function snap(v: number, step: number): number {
  const q = step / 10;
  return +(Math.round(v / q) * q).toPrecision(12);
}

/** The two expressions a new function plot opens with. */
export const DEFAULT_EXPRS = ["x^2 - 2x - 3", "(1, -4)"];
