/**
 * The four chart kinds of the Graph block, as SVG: bar, line, scatter, pie.
 *
 * Everything a chart shows can be clicked while it is being edited: its title
 * and axis names, and each bar, dot and slice, which carry a `data-key` naming
 * them (`ChartCard.tsx` opens on it). A finished chart carries none, and none
 * of the "Name this axis" prompts.
 *
 * This file draws and nothing else; `useNoteGraphs` has the DOM.
 */
import { H, PALETTE, W, esc, fmt, nice } from "./graphs";

export type ChartKind = "bar" | "line" | "scatter" | "pie";

/** What a student may choose for one bar, dot or slice. */
export interface ChartLook {
  color?: string;
  /** A scatter dot's own label; the others are labelled by their row. */
  name?: string;
}

/** A chart's rows: a label (or an x value, for a scatter), a number, its look. */
export type ChartRow = [label: string, value: number, look?: ChartLook];

export interface ChartOptions {
  /** The axis names. */
  x?: string;
  y?: string;
  /** The line's own colour. */
  line?: string;
  /** False once it is done: no prompts, no "+", nothing to click. */
  editing?: boolean;
  /** How wide it is shown, which is how wide it is drawn. */
  width?: number;
  /** The scale it was last drawn on, kept while it still suits the values. */
  was?: Partial<ChartFreeze>;
}

/** The colours on offer, by name, in the order a pie's slices take them: no two
 *  that a colour-blind reader confuses are neighbours. */
export const COLORS: { name: string; value: string }[] = [
  { name: "Green", value: PALETTE[0] }, { name: "Blue", value: PALETTE[1] },
  { name: "Orange", value: PALETTE[2] }, { name: "Purple", value: PALETTE[3] },
  { name: "Pink", value: PALETTE[4] }, { name: "Gold", value: "var(--c-amber)" },
  { name: "Teal", value: PALETTE[5] }, { name: "Brown", value: "var(--c-brown)" },
  { name: "Red", value: "var(--c-crimson)" }, { name: "Gray", value: "var(--ink-400)" },
];

/** A stored colour, if it is one of ours. */
export const knownColor = (c: string | undefined) => (COLORS.some(o => o.value === c) ? c : undefined);

/** The colour a row is drawn in: its own, or its place's. Only a pie's rows
 *  differ until someone makes them. */
export function rowColor(kind: ChartKind, i: number, own?: string, line?: string): string {
  return knownColor(own) ?? (kind === "pie" ? COLORS[i % COLORS.length].value
    : (kind === "line" && knownColor(line)) || PALETTE[0]);
}

export interface ChartModel {
  kind: ChartKind;
  /** Pixel → value, for dragging a bar or a point. */
  toValue?: (py: number) => number;
  toX?: (px: number) => number;
  lo?: number;
  hi?: number;
  step?: number;
  xLo?: number;
  xHi?: number;
  xStep?: number;
  /** Pie only: which row each slice is, its angles, and the total. */
  slices?: number[];
  starts?: number[];
  ends?: number[];
  total?: number;
  cx?: number;
  cy?: number;
}

/** The chart axes are frozen while a drag is running, so they do not jump. */
export interface ChartFreeze {
  lo: number; hi: number; step: number;
  xLo?: number; xHi?: number; xStep?: number;
}

/** A row that can be drawn, and which one it is. */
interface Item { i: number; label: string; value: number; color: string; name: string }

interface Drawing { svg: string; model: ChartModel | null }

interface Input {
  kind: ChartKind;
  items: Item[];
  freeze?: ChartFreeze | null;
  options: ChartOptions;
  editing: boolean;
  width: number;
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, Math.max(1, n - 1)).trimEnd()}…` : s);

/** What makes a part of the chart open its card. */
function opens(editing: boolean, key: string, label: string): string {
  return editing ? ` data-key="${key}" tabindex="0" role="button" aria-label="${esc(label)}"` : "";
}

/** A title or an axis name: what it says, or a faint prompt for one. */
function nameText(input: { editing: boolean; key: string; text: string; prompt: string; cls: string; at: string }): string {
  const { editing, key, text, prompt, cls, at } = input;
  if (!text && !editing) return "";
  return `<text ${at} class="${cls}${text ? "" : " ch-empty"}"`
    + `${opens(editing, key, text ? `${text}. Edit` : prompt)}>${esc(text || prompt)}</text>`;
}

const rowOpens = (editing: boolean, it: Item, says: string) => opens(editing, `row-${it.i}`, `${says}. Edit`);

// ── pie ────────────────────────────────────────────────────────────────────

interface Round { cx: number; cy: number; r: number }

/** Slide labels on one side `gap` apart, without leaving the chart. */
function spread(ys: number[], gap: number): number[] {
  const out = [...ys];
  for (let i = 1; i < out.length; i += 1) out[i] = Math.max(out[i], out[i - 1] + gap);
  const floor = H - 32;
  for (let i = out.length - 1; i >= 0; i -= 1) {
    out[i] = Math.min(out[i], i === out.length - 1 ? floor : out[i + 1] - gap);
  }
  return out;
}

function pieLabels(slices: { it: Item; mid: number; pct: number }[], { cx, cy, r }: Round): string {
  let g = "";
  for (const side of [1, -1]) {
    const mine = slices.filter(s => (Math.cos(s.mid) >= 0 ? 1 : -1) === side)
      .sort((a, b) => Math.sin(a.mid) - Math.sin(b.mid));
    // Its share goes under a name where there is little room beside the pie.
    const under = mine.length <= 8;
    const ys = spread(mine.map(s => cy + (r + 16) * Math.sin(s.mid)), under ? 42 : 24);
    const room = Math.floor((cx - r - 28) / 8) - (under ? 0 : 5);
    mine.forEach(({ it, mid, pct }, n) => {
      const edge = [cx + (r + 3) * Math.cos(mid), cy + (r + 3) * Math.sin(mid)];
      const x = cx + side * (r + 26);
      g += `<path d="M${edge[0].toFixed(1)},${edge[1].toFixed(1)}L${(x - side * 4).toFixed(1)},${ys[n].toFixed(1)}" `
        + 'fill="none" stroke="var(--ink-300)"/>'
        + `<text x="${x}" y="${(ys[n] + 5).toFixed(1)}" text-anchor="${side > 0 ? "start" : "end"}" `
        + `class="ch-lab" data-open="row-${it.i}">${esc(cut(it.label, room))}`
        + `<tspan ${under ? `x="${x}" dy="18"` : 'dx="6"'} class="ch-pct">${pct}%</tspan></text>`;
    });
  }
  return g;
}

function drawPie({ items, editing, width }: Input): Drawing {
  const [cx, cy, r] = [width / 2, H / 2 + 18, Math.min(112, width / 5)];
  const shown = items.filter(it => it.value > 0);
  const total = shown.reduce((a, it) => a + it.value, 0);
  if (!total) return { svg: "", model: null };
  const starts: number[] = [];
  const ends: number[] = [];
  const labels: { it: Item; mid: number; pct: number }[] = [];
  let g = "";
  let a0 = -Math.PI / 2;
  const at = (a: number) => `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
  shown.forEach(it => {
    const fr = it.value / total;
    const a1 = a0 + fr * Math.PI * 2;
    // A single slice covering everything cannot be drawn as an arc to itself.
    const d = fr >= 0.9999
      ? `M${cx},${cy - r}A${r},${r} 0 1 1 ${cx - 0.01},${cy - r}Z`
      : `M${cx},${cy}L${at(a0)}A${r},${r} 0 ${a1 - a0 > Math.PI ? 1 : 0} 1 ${at(a1)}Z`;
    const pct = Math.round(fr * 100);
    const says = `${it.label}: ${fmt(it.value)} (${pct}%)`;
    g += `<path class="ch-hit" d="${d}" fill="${it.color}" stroke="var(--bg-panel)" stroke-width="2" `
      + `data-tip="${esc(says)}"${rowOpens(editing, it, says)}/>`;
    labels.push({ it, mid: (a0 + a1) / 2, pct });
    starts.push(a0 + Math.PI / 2);
    ends.push(a1 + Math.PI / 2);
    a0 = a1;
  });
  g += pieLabels(labels, { cx, cy, r });
  // A handle on each internal boundary drags the split between two slices.
  if (editing) {
    ends.slice(0, -1).forEach((end, i) => {
      const [x, y] = at(end - Math.PI / 2).split(",");
      g += `<circle class="ch-drag pie-h" data-i="${i}" cx="${x}" cy="${y}" r="8"/>`;
    });
  }
  return { svg: g, model: { kind: "pie", slices: shown.map(it => it.i), starts, ends, total, cx, cy } };
}

// ── the three with axes ────────────────────────────────────────────────────

interface Frame {
  svg: string;
  left: number; right: number; top: number; bottom: number;
  lo: number; hi: number; step: number;
  sy: (v: number) => number;
  toValue: (py: number) => number;
}

interface Scale { lo: number; hi: number; step: number }

/** A round scale that takes in `values`. */
function scale(values: number[], parts: number): Scale {
  const lo = Math.min(...values);
  let hi = Math.max(...values);
  if (hi === lo) hi = lo + 1;
  const step = nice((hi - lo) / parts);
  return { lo: Math.floor(lo / step) * step, hi: Math.ceil(hi / step) * step, step };
}

/** The scale it had, unless a value is off it or it is twice what they need:
 *  one bar changed does not redraw all the others. */
function settle(was: { lo?: number; hi?: number; step?: number }, now: Scale): Scale {
  const { lo, hi, step } = was;
  if (lo === undefined || hi === undefined || !step) return now;
  const suits = now.lo >= lo && now.hi <= hi && (now.hi - now.lo) * 2 > hi - lo;
  return suits ? { lo, hi, step } : now;
}

/** The axis names, the value lines and their numbers, over `under` for labels. */
function drawFrame({ items, freeze, options, editing, width }: Input, under = 40): Frame {
  const named = (s?: string) => !!s || editing;
  const left = 54 + (named(options.y) ? 26 : 0);
  const bottom = H - under - (named(options.x) ? 26 : 0);
  const [right, top] = [width - 24, 54];
  const { lo, hi, step } = freeze ?? settle(options.was ?? {}, scale([0, ...items.map(it => it.value)], 5));
  const sy = (v: number) => bottom - (v - lo) / (hi - lo) * (bottom - top);

  const midY = (top + bottom) / 2;
  let svg = nameText({
    editing, key: "x", text: options.x ?? "", prompt: "Name this axis", cls: "ch-ax",
    at: `x="${(left + right) / 2}" y="${H - 14}" text-anchor="middle"`,
  }) + nameText({
    editing, key: "y", text: options.y ?? "", prompt: "Name this axis", cls: "ch-ax",
    at: `x="22" y="${midY}" text-anchor="middle" transform="rotate(-90 22 ${midY})"`,
  });
  for (let v = lo; v <= hi + step / 2; v += step) {
    const y = sy(v).toFixed(1);
    svg += `<line x1="${left}" y1="${y}" x2="${right}" y2="${y}" `
      + `stroke="${Math.abs(v) < step / 2 ? "var(--ink-400)" : "var(--ink-100)"}"/>`
      + `<text x="${left - 10}" y="${(sy(v) + 5).toFixed(1)}" text-anchor="end" class="ch-num">`
      + `${fmt(+v.toPrecision(10))}</text>`;
  }
  return {
    svg, left, right, top, bottom, lo, hi, step, sy,
    toValue: py => lo + (bottom - py) / (bottom - top) * (hi - lo),
  };
}

/** A least-squares line, when there is more than one point to fit. */
function trend(points: [number, number][], f: Frame, sx: (x: number) => number, xLo: number, xHi: number): string {
  const n = points.length;
  if (n < 2) return "";
  const mx = points.reduce((a, [x]) => a + x, 0) / n;
  const my = points.reduce((a, [, y]) => a + y, 0) / n;
  const sxx = points.reduce((a, [x]) => a + (x - mx) ** 2, 0);
  if (!sxx) return "";
  const m = points.reduce((a, [x, y]) => a + (x - mx) * (y - my), 0) / sxx;
  const c = my - m * mx;
  return `<line x1="${sx(xLo).toFixed(1)}" y1="${f.sy(m * xLo + c).toFixed(1)}" `
    + `x2="${sx(xHi).toFixed(1)}" y2="${f.sy(m * xHi + c).toFixed(1)}" `
    + 'stroke="var(--c-amber)" stroke-width="2" stroke-dasharray="6 5"/>'
    + `<text x="${f.right}" y="${f.top - 10}" text-anchor="end" class="ch-num">`
    + `y = ${fmt(m)}x ${c < 0 ? "−" : "+"} ${fmt(Math.abs(c))}</text>`;
}

function drawScatter(input: Input): Drawing {
  const { freeze, editing, options: { was } } = input;
  const items = input.items.filter(it => Number.isFinite(parseFloat(it.label)));
  if (!items.length) return { svg: "", model: null };
  const f = drawFrame({ ...input, items });
  const xOf = (it: Item) => parseFloat(it.label);
  const s = settle({ lo: was?.xLo, hi: was?.xHi, step: was?.xStep }, scale(items.map(xOf), 6));
  const [xLo, xHi, xStep] = [freeze?.xLo ?? s.lo, freeze?.xHi ?? s.hi, freeze?.xStep ?? s.step];
  const wide = f.right - f.left;
  const sx = (x: number) => f.left + (x - xLo) / (xHi - xLo) * wide;

  let g = f.svg;
  for (let x = xLo; x <= xHi + xStep / 2; x += xStep) {
    g += `<text x="${sx(x).toFixed(1)}" y="${f.bottom + 24}" text-anchor="middle" class="ch-num">`
      + `${fmt(+x.toPrecision(10))}</text>`;
  }
  g += trend(items.map(it => [xOf(it), it.value]), f, sx, xLo, xHi);
  items.forEach(it => {
    const [x, y] = [sx(xOf(it)), f.sy(it.value)];
    const says = `${it.name ? `${it.name} ` : ""}(${fmt(xOf(it))}, ${fmt(it.value)})`;
    if (it.name) {
      // Above its dot, clear of the trend line, and never off the side.
      const [side, dx] = x > f.right - 60 ? ["end", 8] : x < f.left + 60 ? ["start", -8] : ["middle", 0];
      g += `<text x="${(x + Number(dx)).toFixed(1)}" y="${(y < f.top + 14 ? y + 26 : y - 15).toFixed(1)}" `
        + `text-anchor="${side}" class="ch-lab" data-open="row-${it.i}">${esc(cut(it.name, 18))}</text>`;
    }
    g += `<circle class="ch-hit ch-drag" data-i="${it.i}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="8" `
      + `fill="${it.color}" stroke="var(--bg-panel)" stroke-width="2" data-tip="${esc(says)}"${rowOpens(editing, it, says)}/>`;
  });
  return {
    svg: g,
    model: {
      kind: "scatter", lo: f.lo, hi: f.hi, step: f.step, xLo, xHi, xStep, toValue: f.toValue,
      toX: px => xLo + (px - f.left) / wide * (xHi - xLo),
    },
  };
}

function bars({ items, editing }: Input, f: Frame, cx: number[], slot: number): string {
  const w = Math.min(48, slot * 0.62);
  let g = items.map((it, n) => {
    const [y0, y1] = [f.sy(0), f.sy(it.value)];
    const says = `${it.label}: ${fmt(it.value)}`;
    return `<rect class="ch-hit ch-drag" data-i="${it.i}" x="${(cx[n] - w / 2).toFixed(1)}" `
      + `y="${Math.min(y0, y1).toFixed(1)}" width="${w.toFixed(1)}" `
      + `height="${Math.max(1, Math.abs(y1 - y0)).toFixed(1)}" rx="5" fill="${it.color}" `
      + `data-tip="${esc(says)}"${rowOpens(editing, it, says)}/>`
      + (editing ? `<rect class="ch-grip" x="${(cx[n] - 11).toFixed(1)}" y="${(y1 - 3).toFixed(1)}" `
        + `width="22" height="6" rx="3" style="stroke:${it.color}"/>` : "");
  }).join("");
  // One slot is kept free for "+" while it is being edited.
  if (cx.length > items.length) {
    const x = cx[items.length];
    const tall = f.bottom - f.top;
    g += '<g class="ch-add" data-act="g-rowadd2" tabindex="0" role="button" aria-label="Add a bar">'
      + `<rect x="${(x - w / 2).toFixed(1)}" y="${(f.top + tall * 0.35).toFixed(1)}" `
      + `width="${w.toFixed(1)}" height="${(tall * 0.65).toFixed(1)}" rx="6"/>`
      + `<text x="${x.toFixed(1)}" y="${(f.top + tall * 0.675 + 8).toFixed(1)}" text-anchor="middle">+</text></g>`;
  }
  return g;
}

function line({ items, options, editing }: Input, f: Frame, cx: number[]): string {
  const color = rowColor("line", 0, undefined, options.line);
  const d = items.map((it, n) => `${n ? "L" : "M"}${cx[n].toFixed(1)},${f.sy(it.value).toFixed(1)}`).join("");
  return `<path d="${d}" fill="none" stroke="${color}" stroke-width="2.8" stroke-linejoin="round"/>`
    + (editing ? `<path d="${d}" class="ch-line" fill="none" stroke="transparent" stroke-width="16"`
      + `${opens(true, "line", "The line. Edit its color")}/>` : "")
    + items.map((it, n) => {
      const says = `${it.label}: ${fmt(it.value)}`;
      return `<circle class="ch-hit ch-drag" data-i="${it.i}" cx="${cx[n].toFixed(1)}" cy="${f.sy(it.value).toFixed(1)}" `
        + `r="7" fill="${it.color}" stroke="var(--bg-panel)" stroke-width="2" `
        + `data-tip="${esc(says)}"${rowOpens(editing, it, says)}/>`;
    }).join("");
}

function drawColumns(input: Input): Drawing {
  const { kind, items, editing } = input;
  const slots = items.length + (kind === "bar" && editing ? 1 : 0);
  // Labels that do not fit side by side are tilted, all of them.
  const longest = Math.max(...items.map(it => it.label.length));
  const tilt = longest * 8 > (input.width - 100) / slots;
  const f = drawFrame(input, tilt ? 40 + Math.min(longest, 12) * 5 : 40);
  const slot = (f.right - f.left) / slots;
  const cx = Array.from({ length: slots }, (_, n) => f.left + slot * (n + 0.5));
  const labels = items.map((it, n) => {
    const [x, y] = [tilt ? cx[n] + 6 : cx[n], f.bottom + (tilt ? 18 : 24)];
    const how = tilt ? `text-anchor="end" transform="rotate(-40 ${x.toFixed(1)} ${y})"` : 'text-anchor="middle"';
    return `<text x="${x.toFixed(1)}" y="${y}" ${how} class="ch-lab" data-open="row-${it.i}">`
      + `${esc(tilt ? cut(it.label, 12) : it.label)}</text>`;
  }).join("");
  return {
    svg: f.svg + labels + (kind === "bar" ? bars(input, f, cx, slot) : line(input, f, cx)),
    model: { kind, lo: f.lo, hi: f.hi, step: f.step, toValue: f.toValue },
  };
}

/** Draw a chart. Returns the SVG body and the model the drags need. */
export function renderChart(
  kind: ChartKind, title: string, rows: ChartRow[], freeze?: ChartFreeze | null, options: ChartOptions = {},
): Drawing {
  const editing = options.editing !== false;
  const items = rows
    .map(([label, value, look], i): Item => ({
      i, label, value, name: look?.name ?? "", color: rowColor(kind, i, look?.color, options.line),
    }))
    .filter(it => it.label !== "" && Number.isFinite(it.value));
  const width = options.width ?? W;
  const head = nameText({
    editing, key: "title", text: title, prompt: "Add a title", cls: "ch-ttl",
    at: `x="${width / 2}" y="32" text-anchor="middle"`,
  });
  if (!items.length) return { svg: head, model: null };
  const draw = kind === "pie" ? drawPie : kind === "scatter" ? drawScatter : drawColumns;
  const { svg, model } = draw({ kind, items, freeze, options, editing, width });
  return { svg: head + svg, model };
}

/** The default data each chart kind starts with. */
export const CHART_DATA: Record<ChartKind, { title: string; rows: ChartRow[]; x?: string; y?: string }> = {
  bar: {
    title: "Study Hours",
    rows: [["Mon", 3], ["Tue", 5], ["Wed", 2], ["Thu", 6], ["Fri", 4]],
  },
  line: {
    title: "Quiz Scores",
    rows: [["Wk 1", 62], ["Wk 2", 70], ["Wk 3", 68], ["Wk 4", 81], ["Wk 5", 88]],
  },
  scatter: {
    title: "Hours vs. Score", x: "Hours", y: "Score",
    rows: [["1", 58], ["2", 64], ["3", 70], ["4", 73], ["5", 82], ["6", 88]],
  },
  pie: {
    title: "Grade Weighting",
    rows: [["Lectures", 35], ["Readings", 25], ["Labs", 20], ["Exams", 20]],
  },
};
