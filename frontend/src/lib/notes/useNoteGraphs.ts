"use client";
/**
 * The Graph block's behaviour: build one, render it, and let the student edit
 * it by dragging the picture — a curve, a point, a bar, a scatter dot, a pie
 * boundary — with the expression or the value written back as they go. A click
 * on a part of a chart asks for its card (`components/notes/ChartCard.tsx`).
 *
 * Ported from the plot/chart half of `designs/notes-graph.js`. The drawing and
 * the maths live in `graphs.ts` and are tested there; this is the DOM.
 */
import React from "react";

import {
  DEFAULT_EXPRS, PALETTE, W, H, compile, compose, esc, fmt, nextColor,
  parseView, renderLegend, renderPlot, snap, viewAttr, zoomView,
  type PlotModel, type PlotRow, type Trace, type View,
} from "./graphs";
import {
  CHART_DATA, renderChart, type ChartFreeze, type ChartKind, type ChartModel, type ChartRow,
} from "./charts";
import {
  ROW_NOUN, chartOptions, chartRow, chartRows, chartTitle, dressRows, isEditing, kindOf,
  numberLabels, rowsOf, setInput, snapGraph, wordLabels,
} from "./chartParts";
import { GRAPH_KINDS, REMOVE_HANDLE } from "./blocks";
import { useLatest } from "./useLatest";

/** A plot row's expression input. */
const exprRow = (value: string, color: string) =>
  `<div class="pl-row" data-c="${color}"><span class="pl-dot" style="background:${color}"></span>`
  + `<input class="pl-expr" type="text" spellcheck="false" value="${esc(value)}" `
  + 'aria-label="Expression">'
  + '<button class="pl-del" data-act="g-del" aria-label="Remove">×</button></div>';

export interface GraphOptions {
  kind?: ChartKind | "fn";
  exprs?: string[];
  title?: string;
  rows?: ChartRow[];
  /** The axis names. */
  x?: string;
  y?: string;
  view?: string;
  final?: boolean;
}

/** The markup for a new graph block. */
export function graphHTML(o: GraphOptions = {}): string {
  const kind = o.kind || "fn";
  const data = o.rows
    ? { title: o.title || "", rows: o.rows, x: o.x, y: o.y }
    : CHART_DATA[kind === "fn" ? "bar" : kind];
  const exprs = o.exprs?.length ? o.exprs : DEFAULT_EXPRS;
  const axes = (["x", "y"] as const).map(k => (data[k] ? ` data-${k}="${esc(data[k])}"` : "")).join("");

  return `<div class="blk gx" contenteditable="false" data-blk="graph" data-kind="${kind}" `
    + `data-view="${o.view || `0,0,${(20 / W).toFixed(6)}`}" data-final="${o.final ? 1 : 0}"${axes}>${REMOVE_HANDLE}`
    + '<div class="g-head"><div class="g-kinds">'
    + GRAPH_KINDS.map(k => `<button data-act="g-kind" data-k="${k.key}" title="${k.label}" `
      + `class="${k.key === kind ? "on" : ""}">`
      + '<svg viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.7" '
      + `stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${k.icon}"/></svg>`
      + `${k.label}</button>`).join("")
    + '</div><span class="g-sp"></span>'
    + '<button class="g-btn g-done" data-act="g-final">Done</button>'
    + '<button class="g-btn g-edit" data-act="g-edit">Edit</button></div>'
    + '<div class="g-body"><div class="g-side">'
    + '<div class="fn-side"><div class="pl-list">'
    + exprs.map((e, i) => exprRow(e, PALETTE[i % PALETTE.length])).join("")
    + '</div><button class="g-link" data-act="g-add">Add expression</button>'
    + '<div class="pl-sliders"></div></div>'
    + `<div class="ch-side"><input class="ch-title" type="text" value="${esc(data.title)}" `
    + 'placeholder="Title" aria-label="Chart title">'
    + `<div class="ch-rows">${data.rows.map(([l, v]) => chartRow(l, v)).join("")}</div>`
    + '<button class="g-link" data-act="g-rowadd">Add row</button></div>'
    + '</div><div class="pl-canvas ch-canvas">'
    + `<svg class="pl-svg" viewBox="0 0 ${W} ${H}"></svg>`
    + `<svg class="ch-svg" viewBox="0 0 ${W} ${H}"></svg>`
    + '<div class="pl-zoom"><button data-act="g-zin" aria-label="Zoom in">+</button>'
    + '<button data-act="g-zout" aria-label="Zoom out">−</button>'
    + '<button data-act="g-home" aria-label="Reset view">⌂</button></div>'
    + '<div class="ch-tip"></div><div class="pl-legend"></div></div></div></div><p><br></p>';
}

/** Per-block state the renderer and the drags share. */
interface BlockState {
  plot?: PlotModel;
  chart?: ChartModel | null;
  freeze?: ChartFreeze | null;
}

const STATE = new WeakMap<HTMLElement, BlockState>();

/** Narrower than this a graph is shown smaller, not drawn narrower. */
const LEAST_W = 280;

/** How wide a drawing is, in the pixels it is drawn in. */
const drawnWidth = (svg: Element) => Number(svg.getAttribute("viewBox")?.split(" ")[2]) || W;

/** Draw a graph again when its place gets wider or narrower: its half of a row
 *  is resized, or Ask Clov opens. */
const watcher = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(seen => {
  seen.forEach(({ target }) => {
    const block = target.closest<HTMLElement>(".blk");
    if (block && target.clientWidth && fitted(target) !== drawnWidth(target)) drawGraph(block);
  });
});

/** The width to draw at: what is shown, or as it was where nothing is. */
const fitted = (svg: Element) => (svg.clientWidth ? Math.max(LEAST_W, svg.clientWidth) : drawnWidth(svg));

function fit(svg: Element): number {
  const width = fitted(svg);
  svg.setAttribute("viewBox", `0 0 ${width} ${H}`);
  watcher?.observe(svg);
  return width;
}

const plotRows = (b: HTMLElement): PlotRow[] =>
  [...b.querySelectorAll<HTMLElement>(".pl-row")].map(r => ({
    src: r.querySelector<HTMLInputElement>(".pl-expr")?.value ?? "",
    color: r.dataset.c || PALETTE[0],
    h: Number(r.dataset.h) || 0,
    k: Number(r.dataset.k) || 0,
  }));

const paramValues = (b: HTMLElement): Record<string, number> => {
  const p: Record<string, number> = {};
  b.querySelectorAll<HTMLElement>(".pl-sl").forEach(s => {
    p[s.dataset.p!] = parseFloat(s.querySelector<HTMLInputElement>("input")!.value);
  });
  return p;
};

/** Give every free parameter a slider, and take away the ones nothing uses. */
function syncSliders(b: HTMLElement): void {
  const rows = plotRows(b);
  const needed = [...new Set(rows.flatMap(r => compile(r.src).params))];
  const box = b.querySelector(".pl-sliders");
  if (!box) return;

  const have: Record<string, boolean> = {};
  box.querySelectorAll<HTMLElement>(".pl-sl").forEach(s => {
    if (!needed.includes(s.dataset.p!)) s.remove();
    else have[s.dataset.p!] = true;
  });
  needed.filter(p => !have[p]).forEach(p => {
    box.insertAdjacentHTML("beforeend",
      `<label class="pl-sl" data-p="${p}"><span>${p}</span>`
      + `<input type="range" min="-10" max="10" step="0.1" value="1" aria-label="${p}">`
      + "<output>1</output></label>");
  });
  [...box.querySelectorAll<HTMLElement>(".pl-sl")]
    .sort((x, y) => x.dataset.p!.localeCompare(y.dataset.p!))
    .forEach(s => box.appendChild(s));

  // A row that will not compile is marked, rather than silently drawing nothing.
  [...b.querySelectorAll<HTMLElement>(".pl-row")].forEach((r, i) => {
    r.classList.toggle("bad", compile(rows[i]?.src ?? "").kind === "err");
  });
}

function drawPlot(b: HTMLElement, trace?: Trace): void {
  const svg = b.querySelector(".pl-svg");
  if (!svg) return;
  const { svg: body, model } = renderPlot(
    plotRows(b), parseView(b.dataset.view), paramValues(b), trace, fit(svg),
  );
  svg.innerHTML = body;
  STATE.set(b, { ...STATE.get(b), plot: model });
  const legend = b.querySelector(".pl-legend");
  if (legend) legend.innerHTML = renderLegend(plotRows(b), paramValues(b));
}

function drawChart(b: HTMLElement): void {
  const svg = b.querySelector(".ch-svg");
  if (!svg) return;
  const state = STATE.get(b);
  dressRows(b);
  const kind = kindOf(b);
  const { svg: body, model } = renderChart(kind, chartTitle(b), chartRows(b), state?.freeze, {
    ...chartOptions(b), width: fit(svg), was: state?.chart?.kind === kind ? state.chart : undefined,
  });
  svg.innerHTML = body;
  STATE.set(b, { ...state, chart: model });
}

/** Draw a graph block, whichever kind it is. */
export function drawGraph(b: HTMLElement): void {
  if (!b.dataset.kind || b.dataset.kind === "fn") {
    syncSliders(b);
    drawPlot(b);
  } else {
    drawChart(b);
  }
}

/** Draw every graph block in `root`. */
export function drawAllGraphs(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>('.blk[data-blk="graph"]').forEach(drawGraph);
}

interface Drag {
  block: HTMLElement;
  svg: SVGSVGElement;
  /** Panning the plot's background. */
  pan?: { x: number; y: number; view: View };
  /** Dragging a curve, a point, a bar, a dot or a pie boundary. */
  item?: {
    /** Where it was pressed. Until it moves, it is a click. */
    from: { x: number; y: number };
    moved: boolean;
    key?: string;
    index: number;
    curve: boolean;
    point: boolean;
    verticalLine: boolean;
    row?: HTMLElement;
    input?: HTMLInputElement;
    x0: number;
    y0: number;
    h0: number;
    k0: number;
  };
}

/** How far a press moves before it is a drag. */
const DRAG_FROM = 4;

export interface NoteGraphsInput {
  rootRef: React.RefObject<HTMLElement | null>;
  readOnly: boolean;
  onChange: () => void;
  /** Lets Undo take back what was done to `block` since this was called. */
  track: (block: HTMLElement) => () => void;
  /** A part of a chart was clicked: open its card. */
  onPart: (block: HTMLElement, key: string, at: Element) => void;
  /** A part of a chart is dragged: before its first change, after each, and once
   *  it is let go. A card open on the chart stays open meanwhile. */
  onDrag?: (block: HTMLElement, stage: "start" | "move" | "end") => void;
}

/** `track`, over the note's own undo steps. */
export function trackGraph(
  block: HTMLElement, page: () => string, record: (before: string, undo: () => void, redo: () => void) => void,
): () => void {
  const before = page();
  const was = snapGraph(block);
  return () => {
    const is = snapGraph(block);
    const then = (put: () => void) => () => {
      put();
      drawGraph(block);
      // The part that had the focus is gone; the next Ctrl+Z or Ctrl+Y is the note's.
      block.closest<HTMLElement>("[data-notes]")?.focus({ preventScroll: true });
    };
    record(before, then(was), then(is));
  };
}

export function useNoteGraphs(input: NoteGraphsInput): void {
  const { rootRef, readOnly } = input;
  const latest = useLatest(input);
  const dragRef = React.useRef<Drag | null>(null);
  const commitRef = React.useRef<(() => void) | null>(null);

  // A chart that can be edited shows more than one that cannot.
  React.useEffect(() => {
    if (rootRef.current) drawAllGraphs(rootRef.current);
  }, [rootRef, readOnly]);

  React.useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    /** How large a drawing is shown: 1, but in a very narrow place. */
    const shownAt = (svg: Element, r: DOMRect) => Math.min(r.width / drawnWidth(svg), r.height / H) || 1;

    const svgPoint = (svg: Element, e: MouseEvent) => {
      const r = svg.getBoundingClientRect();
      const k = shownAt(svg, r);
      return {
        px: (e.clientX - r.left - r.width / 2) / k + drawnWidth(svg) / 2,
        py: (e.clientY - r.top - r.height / 2) / k + H / 2,
      };
    };

    /** Start dragging a curve, a point, a bar, a dot or a pie boundary. */
    const onItemDown = (e: PointerEvent) => {
      const handle = (e.target as HTMLElement).closest?.(".ch-drag, .pl-drag, .pl-hit");
      if (!handle) return;
      const block = handle.closest(".blk") as HTMLElement | null;
      if (!block || !isEditing(block)) return;
      e.preventDefault();
      e.stopPropagation();

      const svg = (handle as SVGElement).ownerSVGElement!;
      try { svg.setPointerCapture(e.pointerId); } catch { /* not every browser */ }

      // A chart's axes are frozen for the drag, so the bar does not chase a
      // rescaled axis as it is pulled.
      const state = STATE.get(block);
      if (state?.chart && block.dataset.kind !== "fn") {
        const c = state.chart;
        STATE.set(block, {
          ...state,
          freeze: {
            lo: c.lo!, hi: c.hi!, step: c.step!,
            xLo: c.xLo, xHi: c.xHi, xStep: c.xStep,
          },
        });
      }

      const index = Number(
        (handle as HTMLElement).dataset.i ?? (handle as HTMLElement).dataset.r,
      );
      const curve = handle.classList.contains("pl-hit");
      const item: NonNullable<Drag["item"]> = {
        from: { x: e.clientX, y: e.clientY },
        moved: false,
        key: (handle as HTMLElement).dataset.key,
        index,
        curve,
        point: handle.classList.contains("pl-drag"),
        verticalLine: handle.classList.contains("pl-hit-x"),
        x0: 0, y0: 0, h0: 0, k0: 0,
      };

      if (curve) {
        const model = STATE.get(block)?.plot;
        const p = svgPoint(svg, e);
        const row = block.querySelectorAll<HTMLElement>(".pl-row")[index];
        const input = row?.querySelector<HTMLInputElement>(".pl-expr") ?? undefined;
        // The UNSHIFTED expression is remembered once, so repeated drags
        // compose against the original rather than re-shifting a shifted one.
        if (row && row.dataset.base == null) row.dataset.base = input?.value ?? "";
        Object.assign(item, {
          row,
          input,
          x0: model ? model.X(p.px) : 0,
          y0: model ? model.Y(p.py) : 0,
          h0: Number(row?.dataset.h) || 0,
          k0: Number(row?.dataset.k) || 0,
        });
      }

      commitRef.current = latest.current.track(block);
      dragRef.current = { block, svg, item };
      block.classList.add("dragging");
      const tip = block.querySelector<HTMLElement>(".ch-tip");
      if (tip) tip.style.opacity = "0";
    };

    /** Start panning the plot background. */
    const onCanvasDown = (e: PointerEvent) => {
      const svg = (e.target as HTMLElement).closest?.(".pl-svg") as SVGSVGElement | null;
      if (!svg) return;
      const block = svg.closest(".blk") as HTMLElement | null;
      if (!block || !isEditing(block)) return;
      e.preventDefault();
      try { svg.setPointerCapture(e.pointerId); } catch { /* not every browser */ }
      commitRef.current = latest.current.track(block);
      dragRef.current = {
        block, svg,
        pan: { x: e.clientX, y: e.clientY, view: parseView(block.dataset.view) },
      };
      block.classList.add("dragging");
    };

    /** Panning the plot background. */
    const panTo = (drag: Drag, e: PointerEvent): void => {
      if (!drag.pan) return;
      const k = 1 / shownAt(drag.svg, drag.svg.getBoundingClientRect());
      const { view } = drag.pan;
      drag.block.dataset.view = viewAttr({
        cx: view.cx - (e.clientX - drag.pan.x) * k * view.s,
        cy: view.cy + (e.clientY - drag.pan.y) * k * view.s,
        s: view.s,
      });
      drawPlot(drag.block);
    };

    /** Dragging a curve: shift it, and write the shift back as the expression. */
    const dragCurve = (drag: Drag, p: { px: number; py: number }): void => {
      const item = drag.item!;
      const model = STATE.get(drag.block)?.plot;
      if (!model || !item.input) return;
      const x = model.X(p.px);
      const y = model.Y(p.py);
      if (item.verticalLine) {
        setInput(item.input, `x = ${snap(x, model.step)}`);
      } else {
        const h = +(item.h0 + snap(x - item.x0, model.step)).toFixed(4);
        const k = +(item.k0 + snap(y - item.y0, model.step)).toFixed(4);
        if (item.row) { item.row.dataset.h = String(h); item.row.dataset.k = String(k); }
        setInput(item.input, compose(item.row?.dataset.base ?? "", h, k));
      }
      drawPlot(drag.block);
    };

    /** Dragging a plotted point: its coordinates follow the pointer. */
    const dragPoint = (drag: Drag, p: { px: number; py: number }): void => {
      const model = STATE.get(drag.block)?.plot;
      const input = drag.block.querySelectorAll<HTMLInputElement>(".pl-expr")[drag.item!.index];
      if (!model || !input) return;
      setInput(input, `(${snap(model.X(p.px), model.step)}, ${snap(model.Y(p.py), model.step)})`);
      drawPlot(drag.block);
    };

    /**
     * Dragging a pie boundary moves value between the two slices it divides,
     * keeping their total — the rest of the pie does not move.
     */
    const dragPie = (
      drag: Drag, model: ChartModel, rows: HTMLElement[],
      p: { px: number; py: number },
    ): void => {
      const i = drag.item!.index;
      const [one, two] = [rows[model.slices![i]], rows[model.slices![i + 1]]];
      let a = Math.atan2(p.py - model.cy!, p.px - model.cx!) + Math.PI / 2;
      if (a < 0) a += Math.PI * 2;
      const lo = model.starts![i] + 0.04;
      const hi = model.ends![i + 1] - 0.04;
      if (hi <= lo) return;
      a = Math.min(hi, Math.max(lo, a));
      const span = model.ends![i + 1] - model.starts![i];
      const first = one.querySelector<HTMLInputElement>(".ch-v")!;
      const second = two.querySelector<HTMLInputElement>(".ch-v")!;
      const pair = parseFloat(first.value) + parseFloat(second.value);
      const q = pair >= 20 ? 1 : 0.1;
      const v = Math.round((a - model.starts![i]) / span * pair / q) * q;
      setInput(first, +v.toFixed(2));
      setInput(second, +(pair - v).toFixed(2));
      drawChart(drag.block);
    };

    /** Dragging a bar, a line point or a scatter dot. */
    const dragChart = (drag: Drag, p: { px: number; py: number }): void => {
      const model = STATE.get(drag.block)?.chart;
      if (!model) return;
      const rows = rowsOf(drag.block);
      if (model.kind === "pie") { dragPie(drag, model, rows, p); return; }

      const row = rows[drag.item!.index];
      if (!row || !model.toValue) return;
      const y = Math.min(model.hi!, Math.max(model.lo!, model.toValue(p.py)));
      setInput(row.querySelector<HTMLInputElement>(".ch-v")!, snap(y, model.step!));
      if (model.kind === "scatter" && model.toX) {
        const x = Math.min(model.xHi!, Math.max(model.xLo!, model.toX(p.px)));
        setInput(row.querySelector<HTMLInputElement>(".ch-l")!, snap(x, model.xStep!));
      }
      drawChart(drag.block);
    };

    /** Not dragging: trace the nearest curve, or show a chart tooltip. */
    const hover = (e: PointerEvent): void => {
      const svg = (e.target as HTMLElement).closest?.(".pl-svg") as SVGSVGElement | null;
      if (svg) {
        const block = svg.closest(".blk") as HTMLElement | null;
        if (block) drawPlot(block, svgPoint(svg, e));
        return;
      }
      const canvas = (e.target as HTMLElement).closest?.(".ch-canvas") as HTMLElement | null;
      const tip = canvas?.querySelector<HTMLElement>(".ch-tip");
      if (!canvas || !tip) return;
      const hit = (e.target as HTMLElement).closest?.(".ch-hit") as HTMLElement | null;
      if (!hit) { tip.style.opacity = "0"; return; }
      const r = canvas.getBoundingClientRect();
      const k = canvas.offsetWidth / r.width;
      tip.textContent = hit.getAttribute("data-tip");
      tip.style.left = `${(e.clientX - r.left) * k}px`;
      tip.style.top = `${(e.clientY - r.top) * k}px`;
      tip.style.opacity = "1";
    };

    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) { hover(e); return; }
      if (drag.pan) { panTo(drag, e); return; }
      const { item } = drag;
      if (!item) return;
      if (!item.moved) {
        item.moved = Math.hypot(e.clientX - item.from.x, e.clientY - item.from.y) >= DRAG_FROM;
        if (!item.moved) return;
        latest.current.onDrag?.(drag.block, "start");
      }

      const p = svgPoint(drag.svg, e);
      if (item.curve) dragCurve(drag, p);
      else if (item.point) dragPoint(drag, p);
      else dragChart(drag, p);
      latest.current.onDrag?.(drag.block, "move");
    };

    /** Open the card of the part named `key`. */
    const openPart = (block: HTMLElement, key: string | undefined) => {
      const at = key && block.querySelector(`[data-key="${key}"]`);
      if (at) latest.current.onPart(block, key, at);
    };

    const onUp = () => {
      const drag = dragRef.current;
      if (!drag) return;
      dragRef.current = null;
      drag.block.classList.remove("dragging");
      STATE.set(drag.block, { ...STATE.get(drag.block), freeze: null });
      drawGraph(drag.block);
      const { item } = drag;
      const commit = commitRef.current;
      commitRef.current = null;
      if (item && !item.moved) {
        openPart(drag.block, item.key);
        return;
      }
      commit?.();
      if (item) latest.current.onDrag?.(drag.block, "end");
      latest.current.onChange();
    };

    const onOut = (e: PointerEvent) => {
      const svg = (e.target as HTMLElement).closest?.(".pl-svg") as SVGSVGElement | null;
      if (svg && !dragRef.current && !svg.contains(e.relatedTarget as Node)) {
        const block = svg.closest(".blk") as HTMLElement | null;
        if (block) drawPlot(block);
      }
      const canvas = (e.target as HTMLElement).closest?.(".ch-canvas") as HTMLElement | null;
      if (canvas && !canvas.contains(e.relatedTarget as Node)) {
        const tip = canvas.querySelector<HTMLElement>(".ch-tip");
        if (tip) tip.style.opacity = "0";
      }
    };

    let wheelTimer: ReturnType<typeof setTimeout> | null = null;
    const onWheel = (e: WheelEvent) => {
      const svg = (e.target as HTMLElement).closest?.(".pl-svg") as SVGSVGElement | null;
      if (!svg) return;
      const block = svg.closest(".blk") as HTMLElement | null;
      if (!block || !isEditing(block)) return;
      e.preventDefault();
      const { px, py } = svgPoint(svg, e);
      block.dataset.view = viewAttr(
        zoomView(parseView(block.dataset.view), Math.exp(e.deltaY * 0.0015), px, py, drawnWidth(svg)),
      );
      drawPlot(block);
      if (wheelTimer) clearTimeout(wheelTimer);
      wheelTimer = setTimeout(() => latest.current.onChange(), 300);
    };

    let inputTimer: ReturnType<typeof setTimeout> | null = null;
    const onInput = (e: Event) => {
      const target = e.target as HTMLInputElement;
      const block = target.closest?.(".blk.gx") as HTMLElement | null;
      if (!block) return;
      e.stopPropagation();
      target.setAttribute("value", target.value);
      if (target.classList.contains("pl-expr")) {
        // Typing a new expression drops the drag offsets: it is a new curve.
        const row = target.closest(".pl-row") as HTMLElement | null;
        if (row) { delete row.dataset.base; delete row.dataset.h; delete row.dataset.k; }
      }
      if (target.type === "range") {
        const out = target.nextElementSibling;
        if (out) out.textContent = fmt(parseFloat(target.value));
        drawPlot(block);
      } else {
        drawGraph(block);
      }
      if (inputTimer) clearTimeout(inputTimer);
      inputTimer = setTimeout(() => latest.current.onChange(), 250);
    };

    const addExpression = (block: HTMLElement) => {
      const used = [...block.querySelectorAll<HTMLElement>(".pl-row")].map(r => r.dataset.c);
      const color = nextColor(used);
      block.querySelector(".pl-list")?.insertAdjacentHTML("beforeend", exprRow("", color));
      const inputs = block.querySelectorAll<HTMLInputElement>(".pl-expr");
      inputs[inputs.length - 1]?.focus();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.classList?.contains("pl-expr") && e.key === "Enter") {
        e.preventDefault();
        const block = t.closest(".blk") as HTMLElement | null;
        if (block) addExpression(block);
        return;
      }
      // What is drawn has no press of its own from the keyboard.
      const drawn = (e.key === "Enter" || e.key === " ") && t.closest?.(".ch-svg [role='button']");
      const block = drawn && drawn.closest<HTMLElement>(".blk");
      if (!drawn || !block) return;
      e.preventDefault();
      e.stopPropagation();
      if (drawn.hasAttribute("data-key")) openPart(block, drawn.getAttribute("data-key")!);
      else drawn.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    };

    /** One `data-act="g-…"` action on a graph block. */
    type GraphAction = (block: HTMLElement, btn: HTMLElement) => void;

    const GRAPH_ACTIONS: Record<string, GraphAction> = {
      "g-final": block => block.setAttribute("data-final", "1"),
      "g-edit": block => block.setAttribute("data-final", "0"),
      "g-add": block => addExpression(block),
      "g-del": (_block, btn) => btn.closest(".pl-row")?.remove(),
      "g-zin": block => {
        block.dataset.view = viewAttr(zoomView(parseView(block.dataset.view), 0.7, W / 2, H / 2));
      },
      "g-zout": block => {
        block.dataset.view = viewAttr(
          zoomView(parseView(block.dataset.view), 1 / 0.7, W / 2, H / 2),
        );
      },
      "g-home": block => { block.dataset.view = viewAttr({ cx: 0, cy: 0, s: 20 / W }); },
      "g-kind": (block, btn) => {
        const kind = btn.dataset.k!;
        block.setAttribute("data-kind", kind);
        block.querySelectorAll(".g-kinds button")
          .forEach(x => x.classList.toggle("on", x === btn));
        if (kind === "scatter") numberLabels(block);
        else if (kind !== "fn") wordLabels(block);
      },
      "g-rowadd": block => {
        const count = rowsOf(block).length;
        block.querySelector(".ch-rows")?.insertAdjacentHTML(
          "beforeend", chartRow(block.dataset.kind === "scatter" ? count + 1 : "", ""),
        );
        const labels = block.querySelectorAll<HTMLInputElement>(".ch-l");
        labels[labels.length - 1]?.focus();
      },
      "g-rowdel": (_block, btn) => btn.closest(".ch-row")?.remove(),
      // The "+" slot on a bar chart: a new bar the height of the last.
      "g-rowadd2": block => {
        const rows = rowsOf(block);
        const height = parseFloat(rows.at(-1)?.querySelector<HTMLInputElement>(".ch-v")?.value ?? "");
        block.querySelector(".ch-rows")?.insertAdjacentHTML(
          "beforeend",
          chartRow(`${ROW_NOUN.bar[0].toUpperCase()}${ROW_NOUN.bar.slice(1)} ${rows.length + 1}`, Number.isFinite(height) ? height : 1),
        );
        const list = block.querySelector(".ch-rows");
        if (list) list.scrollTop = list.scrollHeight;
      },
    };

    /** A click on something drawn that names a part of the chart. */
    const onDrawn = (e: MouseEvent): void => {
      const at = (e.target as HTMLElement).closest?.("[data-key], [data-open]");
      const block = at?.closest<HTMLElement>(".blk.gx");
      // A bar or a dot is opened as it is let go, in `onUp`.
      if (!at || !block || !isEditing(block) || at.classList.contains("ch-drag")) return;
      e.preventDefault();
      e.stopPropagation();
      openPart(block, at.getAttribute("data-key") ?? at.getAttribute("data-open")!);
    };

    const onClick = (e: MouseEvent) => {
      const btn = (e.target as HTMLElement).closest?.("[data-act^='g-']") as HTMLElement | null;
      const block = btn?.closest(".blk") as HTMLElement | null;
      const run = btn && GRAPH_ACTIONS[btn.dataset.act!];
      if (btn?.dataset.act === "g-dot" && block) {
        e.preventDefault();
        e.stopPropagation();
        latest.current.onPart(block, `row-${rowsOf(block).indexOf(btn.closest<HTMLElement>(".ch-row")!)}`, btn);
        return;
      }
      if (!btn || !block || !run) { onDrawn(e); return; }
      e.preventDefault();
      e.stopPropagation();
      const commit = latest.current.track(block);
      run(block, btn);
      drawGraph(block);
      commit();
      latest.current.onChange();
      // A new bar wants a name.
      if (btn.dataset.act === "g-rowadd2") openPart(block, `row-${rowsOf(block).length - 1}`);
    };

    root.addEventListener("pointerdown", onItemDown, true);
    root.addEventListener("pointerdown", onCanvasDown);
    root.addEventListener("pointermove", onMove);
    root.addEventListener("pointerup", onUp);
    root.addEventListener("pointerout", onOut);
    root.addEventListener("wheel", onWheel, { passive: false });
    root.addEventListener("input", onInput, true);
    root.addEventListener("keydown", onKeyDown, true);
    root.addEventListener("click", onClick, true);

    return () => {
      root.removeEventListener("pointerdown", onItemDown, true);
      root.removeEventListener("pointerdown", onCanvasDown);
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerup", onUp);
      root.removeEventListener("pointerout", onOut);
      root.removeEventListener("wheel", onWheel);
      root.removeEventListener("input", onInput, true);
      root.removeEventListener("keydown", onKeyDown, true);
      root.removeEventListener("click", onClick, true);
      if (wheelTimer) clearTimeout(wheelTimer);
      if (inputTimer) clearTimeout(inputTimer);
    };
  }, [rootRef, latest]);
}
