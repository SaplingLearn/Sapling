/**
 * What a chart block holds, read from and written to its markup.
 *
 * A chart is saved as its rows (`.ch-row`: a label, a value, and `data-c` /
 * `data-name` where one was chosen) with its axis names and line colour on the
 * block. A part of a chart is named by a key: a row by its place, `row-2`.
 */
import { esc } from "./graphs";
import { rowColor, type ChartKind, type ChartOptions, type ChartRow } from "./charts";

/** Keep an input's VALUE ATTRIBUTE in step, so the markup survives a save. */
export function setInput(el: HTMLInputElement, v: string | number): void {
  el.value = String(v);
  el.setAttribute("value", String(v));
}

/** What a chart calls one of its rows. */
export const ROW_NOUN: Record<ChartKind, string> = { bar: "bar", line: "point", scatter: "dot", pie: "slice" };

const dot = '<button class="ch-dot" data-act="g-dot" aria-label="Color"></button>';

/** A chart row: its colour, label and value. */
export const chartRow = (label: string | number, value: string | number) =>
  `<div class="ch-row">${dot}`
  + `<input class="ch-l" type="text" value="${esc(label)}" placeholder="Label" aria-label="Label">`
  + `<input class="ch-v" type="text" value="${esc(value)}" placeholder="0" aria-label="Value">`
  + '<button class="pl-del" data-act="g-rowdel" aria-label="Remove">×</button></div>';

export const kindOf = (blk: HTMLElement) => (blk.dataset.kind || "bar") as ChartKind;

/** Whether a graph is open for editing: not done, in a note that is not. */
export const isEditing = (blk: HTMLElement) =>
  blk.dataset.final !== "1" && blk.closest("[data-notes]")?.getAttribute("contenteditable") !== "false";

export const rowsOf = (blk: HTMLElement) => [...blk.querySelectorAll<HTMLElement>(".ch-row")];
const labelOf = (row: HTMLElement) => row.querySelector<HTMLInputElement>(".ch-l")!;
const valueOf = (row: HTMLElement) => row.querySelector<HTMLInputElement>(".ch-v")!;
const titleOf = (blk: HTMLElement) => blk.querySelector<HTMLInputElement>(".ch-title");

export const chartTitle = (blk: HTMLElement) => titleOf(blk)?.value ?? "";

export const chartRows = (blk: HTMLElement): ChartRow[] => rowsOf(blk).map(r => [
  labelOf(r).value.trim(),
  parseFloat(valueOf(r).value),
  { color: r.dataset.c, name: r.dataset.name },
]);

export const chartOptions = (blk: HTMLElement): ChartOptions => ({
  x: blk.dataset.x, y: blk.dataset.y, line: blk.dataset.line, editing: isEditing(blk),
});

/** Name the rows' fields for the kind of chart, and show each row's colour. */
export function dressRows(blk: HTMLElement): void {
  const kind = kindOf(blk);
  const [first, second] = kind === "scatter" ? ["x", "y"] : ["Label", "Value"];
  rowsOf(blk).forEach((row, i) => {
    if (!row.querySelector(".ch-dot")) row.insertAdjacentHTML("afterbegin", dot);
    const button = row.querySelector<HTMLElement>(".ch-dot")!;
    button.style.background = rowColor(kind, i, row.dataset.c, blk.dataset.line);
    button.setAttribute("aria-label", `Color of ${labelOf(row).value || `${ROW_NOUN[kind]} ${i + 1}`}`);
    labelOf(row).placeholder = first;
    labelOf(row).setAttribute("aria-label", first);
    valueOf(row).setAttribute("aria-label", second);
  });
  const add = blk.querySelector('[data-act="g-rowadd"]');
  if (add) add.textContent = `Add ${ROW_NOUN[kind]}`;
}

/** One part of a chart, as its card shows it. */
export interface ChartPart {
  key: string;
  kind: ChartKind;
  /** The row's label (a scatter's x), or the title's or axis's text. */
  label: string;
  value: string;
  /** A scatter dot's own label. */
  name: string;
  color: string;
  /** Whether the other rows are all this colour already. */
  shared: boolean;
}

export type PartChange = Partial<Pick<ChartPart, "label" | "value" | "name" | "color">>;

const rowIndex = (key: string) => (key.startsWith("row-") ? Number(key.slice(4)) : -1);

export function readPart(blk: HTMLElement, key: string): ChartPart | null {
  const kind = kindOf(blk);
  const part = { key, kind, label: "", value: "", name: "", color: "", shared: true };
  if (key === "title") return { ...part, label: chartTitle(blk) };
  if (key === "x" || key === "y") return { ...part, label: blk.dataset[key] ?? "" };
  if (key === "line") return { ...part, color: rowColor(kind, 0, undefined, blk.dataset.line) };
  const rows = rowsOf(blk);
  const at = rowIndex(key);
  const row = rows[at];
  if (!row) return null;
  const colors = rows.map((r, i) => rowColor(kind, i, r.dataset.c, blk.dataset.line));
  return {
    ...part,
    label: labelOf(row).value, value: valueOf(row).value, name: row.dataset.name ?? "",
    color: colors[at], shared: colors.every(c => c === colors[at]),
  };
}

/** Keep `data-…` only while it says something. */
function setData(el: HTMLElement, name: string, v: string): void {
  if (v) el.dataset[name] = v;
  else delete el.dataset[name];
}

export function writePart(blk: HTMLElement, key: string, change: PartChange): void {
  const { label, value, name, color } = change;
  if (key === "title") {
    const title = titleOf(blk);
    if (title && label !== undefined) setInput(title, label);
    return;
  }
  if (key === "x" || key === "y") {
    if (label !== undefined) setData(blk, key, label);
    return;
  }
  if (key === "line") {
    if (color !== undefined) setData(blk, "line", color);
    return;
  }
  const row = rowsOf(blk)[rowIndex(key)];
  if (!row) return;
  if (label !== undefined) setInput(labelOf(row), label);
  if (value !== undefined) setInput(valueOf(row), value);
  if (name !== undefined) setData(row, "name", name);
  if (color !== undefined) setData(row, "c", color);
}

/** Give every row the colour of one of them. */
export function colorAll(blk: HTMLElement, color: string): void {
  rowsOf(blk).forEach(row => setData(row, "c", color));
}

export const removePart = (blk: HTMLElement, key: string) => rowsOf(blk)[rowIndex(key)]?.remove();

/** A scatter needs numeric x values; word labels become places in the order,
 *  rather than silently drawing nothing. The words stay, as the dots' names. */
export function numberLabels(blk: HTMLElement): void {
  const rows = rowsOf(blk);
  if (rows.every(r => Number.isFinite(parseFloat(labelOf(r).value)))) return;
  rows.forEach((r, i) => {
    const word = labelOf(r).value.trim();
    if (word && !Number.isFinite(Number(word)) && !r.dataset.name) r.dataset.name = word;
    setInput(labelOf(r), i + 1);
  });
}

/** The words a scatter took as names, given back as labels. */
export function wordLabels(blk: HTMLElement): void {
  rowsOf(blk).forEach(r => {
    if (!r.dataset.name) return;
    setInput(labelOf(r), r.dataset.name);
    delete r.dataset.name;
  });
}

/** Everything about a graph that can be changed, to put it back later. */
export function snapGraph(blk: HTMLElement): () => void {
  const html = blk.innerHTML;
  const attrs = [...blk.attributes].map(a => [a.name, a.value] as const);
  return () => {
    blk.innerHTML = html;
    [...blk.attributes].forEach(a => blk.removeAttribute(a.name));
    attrs.forEach(([n, v]) => blk.setAttribute(n, v));
  };
}
