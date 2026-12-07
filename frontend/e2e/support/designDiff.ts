/**
 * The app, measured against the prototype (takeover brief §11; handoff §3.5).
 *
 * `e2e/design/capture-prototype.mjs` drives `Quiz Simulation.dc.html` and
 * writes, for every state, the box and the computed style of each named
 * part. This is the other half: it measures the same parts in the running
 * app, with the same properties, and lists every value that differs.
 *
 * It compares numbers rather than pixels for the reason `measure.mjs`
 * gives: the two ask different questions on purpose, so a pixel diff of
 * them is all difference and no information, while "the Check key is 40px
 * tall, the design says 56" is a thing someone can fix or sign off.
 *
 * **A difference is one of two things.** Either it is approved, with the
 * reason beside it, or it is a bug. There is no third list for differences
 * nobody has looked at: that is how a port drifts. Approved means either an
 * entry in the caller's `APPROVED` (the brief's §4, as values) or the one
 * rule stated here, `TOKEN_RULE`: a colour within a few steps of the
 * design's is the app's token for it, because the repo draws in its own
 * palette and not in new hex. Those are still listed, with both values.
 *
 * What is NOT compared, and why:
 *  - `width` and the box's x, except for parts whose width is the design's
 *    rather than their text's (the column, a round button). A chip that
 *    says "Recursion" is not as wide as one that says "Mitosis".
 *  - Layout mechanics (`display`, `flex-direction`, `grid-template-columns`,
 *    `min-*`). A row can be flex or grid and look the same; what it looks
 *    like is the padding, gap and size, which are compared.
 *  - The font of a part that sets no type of its own (`text` in the
 *    options names the ones that do), and the line-height of a part whose
 *    text cannot wrap (`lines`). An icon button inherits a font nothing is
 *    drawn in; a one-line label centred in a key looks the same at any
 *    line-height.
 *  - The box's y. The two bands' heights are an approved difference, so
 *    every y below the header moves with them; the spaces that make up a
 *    y (padding, gap, height) are each compared on their own.
 */
import fs from "node:fs";
import path from "node:path";

import type { Page } from "@playwright/test";

export const PROTOTYPE_DIR = path.resolve(__dirname, "../design/out/prototype");
export const REPORT_DIR = path.resolve(__dirname, "../design/out/report");

/** The visual properties, as `capture-prototype.mjs` reads them. */
const STYLE_PROPS = [
  "font-family", "font-size", "font-weight", "line-height", "letter-spacing", "text-transform",
  "color", "background-color",
  "border-radius", "padding", "margin", "gap", "box-shadow", "opacity",
  "width", "height",
  "text-align",
] as const;
const SIDES = ["top", "right", "bottom", "left"] as const;

export interface Measured {
  tag: string;
  text: string;
  box: { x: number; y: number; w: number; h: number };
  styles: Record<string, string>;
  border: Record<string, { width: string; style: string; color: string }>;
}

interface ReferencePart {
  src: string;
  count: number;
  elements: Measured[];
}

export interface Reference {
  id: string;
  how: string;
  parts: Record<string, ReferencePart>;
  absent: string[];
}

/** The reference capture of one state, or null when it has not been made. */
export function reference(id: string): Reference | null {
  const file = path.join(PROTOTYPE_DIR, `${id}.json`);
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8")) as Reference;
}

/**
 * Measure the app's parts. `parts` maps the prototype's part name to a CSS
 * selector in the app; every visible match is measured, in document order.
 */
export async function measure(
  page: Page,
  parts: Record<string, string>,
): Promise<Record<string, Measured[]>> {
  return page.evaluate(
    ({ parts, props, sides }) => {
      const out: Record<string, Measured[]> = {};
      for (const [name, selector] of Object.entries(parts)) {
        const found = [...document.querySelectorAll<HTMLElement>(selector)].filter((el) => {
          const r = el.getBoundingClientRect();
          return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== "hidden";
        });
        out[name] = found.map((el) => {
          const r = el.getBoundingClientRect();
          const cs = getComputedStyle(el);
          const styles: Record<string, string> = {};
          for (const p of props) styles[p] = cs.getPropertyValue(p);
          const border: Record<string, { width: string; style: string; color: string }> = {};
          for (const side of sides) {
            border[side] = {
              width: cs.getPropertyValue(`border-${side}-width`),
              style: cs.getPropertyValue(`border-${side}-style`),
              color: cs.getPropertyValue(`border-${side}-color`),
            };
          }
          const text = (el.innerText ?? el.textContent ?? "").replace(/\s+/g, " ").trim();
          return {
            tag: el.tagName.toLowerCase(),
            text: text.length > 90 ? `${text.slice(0, 90)}…` : text,
            box: {
              x: +r.left.toFixed(2),
              y: +r.top.toFixed(2),
              w: +r.width.toFixed(2),
              h: +r.height.toFixed(2),
            },
            styles,
            border,
          };
        });
      }
      return out;
    },
    { parts, props: [...STYLE_PROPS], sides: [...SIDES] },
  );
}

// ── normalising: the same value written two ways is not a difference ─────────

/** Which face, not which fallback chain: `__SUSE_a1b2c3, "SUSE Fallback"` is SUSE. */
function face(value: string): string {
  const first = value.split(",")[0] ?? "";
  for (const name of ["SUSE", "Aleo", "Gummi"]) {
    if (first.toLowerCase().includes(name.toLowerCase())) return name;
  }
  return first.replace(/["']/g, "").trim();
}

/** `rgb(1, 2, 3)` and `rgba(1, 2, 3, 1)` as one spelling; transparent as one word. */
function colour(value: string): string {
  const m = /^rgba?\(([^)]+)\)$/.exec(value.trim());
  if (!m) return value.trim();
  const [r, g, b, a = "1"] = m[1].split(",").map((part) => part.trim());
  if (Number(a) === 0) return "transparent";
  return Number(a) === 1 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${Number(a)})`;
}

/** Every colour inside a longer value (a shadow), respelled. */
function colours(value: string): string {
  return value.replace(/rgba?\([^)]+\)/g, (found) => colour(found));
}

/** Lengths to the half pixel: 22.5px and 22.4px are the same line. */
function lengths(value: string): string {
  return value.replace(/(-?\d+(?:\.\d+)?)px/g, (_, n: string) => `${Math.round(Number(n) * 2) / 2}px`);
}

/** Tracking is hundredths of a pixel: half a pixel would round -0.28 and -0.22 apart. */
function tracking(value: string): string {
  if (value === "normal") return "0px";
  return value.replace(/(-?\d+(?:\.\d+)?)px/g, (_, n: string) => `${Math.round(Number(n) * 100) / 100}px`);
}

/** A flex row's one gap and a grid's `normal 28px` are the same space between cells. */
function gap(value: string): string {
  const [row, column = row] = lengths(value).split(" ");
  if (row === "normal" && column === "normal") return "normal";
  if (row === "normal") return column;
  return row === column ? row : `${row} ${column}`;
}

/** A shadow without the empty layers a utility framework stacks under it. */
function shadow(value: string): string {
  const layers = colours(value)
    .split(/,(?![^(]*\))/)
    .map((layer) => layer.trim())
    .filter((layer) => layer !== "" && !layer.includes("transparent"));
  return layers.length === 0 ? "none" : lengths(layers.join(", "));
}

function normal(prop: string, value: string): string {
  const v = value.trim();
  if (prop === "box-shadow") return shadow(v);
  if (prop === "font-family") return face(v);
  if (prop === "color" || prop === "background-color" || prop.endsWith("-color")) return colour(v);
  if (prop === "text-align") return v === "left" ? "start" : v;
  if (prop === "gap") return gap(v);
  if (prop === "letter-spacing") return tracking(v);
  // Fully round, however it is written.
  if (prop === "border-radius" && /^(999|9999)px$|^3\.35544e\+07px$|^50%$/.test(v)) return "pill";
  return lengths(colours(v));
}

// ── comparing ───────────────────────────────────────────────────────────────

export interface Approved {
  part: string;
  prop: string;
  /** What the app is allowed to measure instead of the design's value. */
  app: string;
  /** Where that was agreed. */
  why: string;
}

export interface Difference {
  part: string;
  prop: string;
  design: string;
  app: string;
  /** The approval it falls under, when it does. */
  approved?: string;
}

export interface Comparison {
  id: string;
  differences: Difference[];
  /** Parts the design shows in this state and the app does not. */
  missing: string[];
  /** Parts the app shows in this state and the design does not. */
  extra: string[];
  compared: number;
}

export interface CompareOptions {
  /** Parts whose width is the design's, not their content's. */
  fixedWidth?: readonly string[];
  /** Parts that set their own type. On any other part the font is whatever
   *  it inherited, which nothing on the screen is drawn in (an icon button,
   *  a row whose words are in its children). */
  text?: readonly string[];
  /** Parts whose text can wrap, so the line-height is visible. A one-line
   *  label centred in a key looks the same at any line-height. */
  lines?: readonly string[];
  /** For a list part, which of the app's rows stands where each of the
   *  design's does. The design's right answer is its second option and the
   *  fixture's is its first: a row is compared with the row in the same
   *  STATE, not at the same index. */
  order?: Record<string, readonly number[]>;
  /** Properties that are layout on that part and not its look: the margin
   *  that centres a column, the height of the cell that fills the screen. */
  skip?: Record<string, readonly string[]>;
  /** Parts not expected in the app's version of this state, with the reason. */
  notHere?: Record<string, string>;
  approved?: readonly Approved[];
}

/** An approval written for `optionRows` covers `optionRows[2]` too. */
const base = (part: string): string => part.replace(/\[\d+\]$/, "");

function approvalFor(
  approved: readonly Approved[],
  part: string,
  prop: string,
  app: string,
): string | undefined {
  return approved.find(
    (entry) => entry.part === base(part) && entry.prop === prop && normal(prop, entry.app) === app,
  )?.why;
}

/** The repo's rule for colour, stated once so the report can cite it. */
export const TOKEN_RULE =
  "the app's token for the design's colour (frontend/CLAUDE.md: tokens, never new hex)";

/** How far apart two colours may be and still be one colour reached through
 *  the app's own palette: its warm neutrals are the simulation's to within a
 *  few steps a channel, and its two borders are 0.10 and 0.18. */
const CHANNEL = 6;
const ALPHA = 0.04;

function channels(value: string): number[] | null {
  if (value === "transparent") return [0, 0, 0, 0];
  const m = /^rgba?\(([^)]+)\)$/.exec(value);
  if (!m) return null;
  const [r, g, b, a = "1"] = m[1].split(",").map((part) => Number(part.trim()));
  return [r, g, b, Number(a)];
}

function sameToken(design: string, app: string): boolean {
  const d = channels(design);
  const a = channels(app);
  if (!d || !a) return false;
  return (
    Math.abs(d[0] - a[0]) <= CHANNEL &&
    Math.abs(d[1] - a[1]) <= CHANNEL &&
    Math.abs(d[2] - a[2]) <= CHANNEL &&
    Math.abs(d[3] - a[3]) <= ALPHA + 1e-9
  );
}

/** Two values that differ only in their colours, each by a token's width. */
function tokenMapped(design: string, app: string): boolean {
  const pattern = /rgba?\([^)]+\)|transparent/g;
  const d = design.match(pattern) ?? [];
  const a = app.match(pattern) ?? [];
  if (d.length === 0 || d.length !== a.length) return false;
  if (design.replace(pattern, "C") !== app.replace(pattern, "C")) return false;
  return d.every((colour, i) => sameToken(colour, a[i]));
}

const TYPE_PROPS = ["font-family", "font-size", "font-weight", "letter-spacing", "text-transform", "text-align"];

function compareElement(
  part: string,
  design: Measured,
  app: Measured,
  options: CompareOptions,
  out: Difference[],
): number {
  let compared = 0;
  const note = (prop: string, d: string, a: string) => {
    compared += 1;
    if (d === a) return;
    const approved =
      approvalFor(options.approved ?? [], part, prop, a) ?? (tokenMapped(d, a) ? TOKEN_RULE : undefined);
    out.push({ part, prop, design: d, app: a, approved });
  };
  const name = base(part);
  const fixed = options.fixedWidth?.includes(name) ?? false;
  const typed = options.text?.includes(name) ?? false;
  const wraps = options.lines?.includes(name) ?? false;
  const skipped = options.skip?.[name] ?? [];
  for (const prop of STYLE_PROPS) {
    if (prop === "width" && !fixed) continue;
    if (TYPE_PROPS.includes(prop) && !typed) continue;
    if (prop === "line-height" && !wraps) continue;
    if (skipped.includes(prop)) continue;
    note(prop, normal(prop, design.styles[prop] ?? ""), normal(prop, app.styles[prop] ?? ""));
  }
  for (const side of SIDES) {
    const d = design.border[side];
    const a = app.border[side];
    // A transparent border holds space and draws nothing: where the box's
    // size is compared anyway, it is no border.
    // Nor does one in the box's own fill, which is how a filled key keeps
    // the size of an outlined one.
    const drawn = (b: { width: string; color: string }, fill: string) => {
      const edge = normal("border-color", b.color);
      return edge === "transparent" || edge === normal("background-color", fill)
        ? "0px"
        : normal("width", b.width);
    };
    const dw = drawn(d, design.styles["background-color"] ?? "");
    const aw = drawn(a, app.styles["background-color"] ?? "");
    note(`border-${side}-width`, dw, aw);
    // A border that is not drawn has no colour worth comparing.
    if (dw === "0px" || aw === "0px") continue;
    note(`border-${side}-color`, normal("border-color", d.color), normal("border-color", a.color));
  }
  if (fixed) note("box.x", `${Math.round(design.box.x)}px`, `${Math.round(app.box.x)}px`);
  return compared;
}

export function compare(
  design: Reference,
  app: Record<string, Measured[]>,
  options: CompareOptions = {},
): Comparison {
  const differences: Difference[] = [];
  const missing: string[] = [];
  const extra: string[] = [];
  let compared = 0;
  for (const [part, measured] of Object.entries(app)) {
    const wanted = design.parts[part]?.elements ?? [];
    if (options.notHere?.[part]) continue;
    const order = options.order?.[part];
    const found = order ? order.map((i) => measured[i]).filter(Boolean) : measured;
    if (wanted.length === 0 && found.length === 0) continue;
    if (wanted.length === 0) {
      extra.push(part);
      continue;
    }
    if (found.length === 0) {
      missing.push(part);
      continue;
    }
    // How many there are is the content's (four options or five), not a
    // style: the ones both have are compared.
    const pairs = Math.min(wanted.length, found.length);
    for (let i = 0; i < pairs; i += 1) {
      const name = wanted.length > 1 || found.length > 1 ? `${part}[${i}]` : part;
      compared += compareElement(name, wanted[i], found[i], options, differences);
    }
  }
  return { id: design.id, differences, missing, extra, compared };
}

// ── reporting ───────────────────────────────────────────────────────────────

/** Collapse `optionRows[0..3]` saying the same thing into one line. */
function collapse(differences: Difference[]): Difference[] {
  const seen = new Map<string, Difference & { n: number }>();
  for (const d of differences) {
    const base = d.part.replace(/\[\d+\]$/, "");
    const key = `${base}|${d.prop}|${d.design}|${d.app}`;
    const had = seen.get(key);
    if (had) had.n += 1;
    else seen.set(key, { ...d, part: base, n: 1 });
  }
  return [...seen.values()].map(({ n, ...d }) => ({ ...d, part: n > 1 ? `${d.part} ×${n}` : d.part }));
}

export function report(result: Comparison, notHere: Record<string, string> = {}): string {
  const all = collapse(result.differences);
  const bugs = all.filter((d) => !d.approved);
  const agreed = all.filter((d) => d.approved);
  const lines = [
    `# ${result.id}`,
    "",
    `${result.compared} values compared. ${bugs.length} differ and are not approved; ${agreed.length} differ as approved.`,
    "",
  ];
  const table = (rows: Difference[], last: (d: Difference) => string) => [
    "| part | property | design | app | |",
    "| --- | --- | --- | --- | --- |",
    ...rows.map((d) => `| ${d.part} | ${d.prop} | \`${d.design}\` | \`${d.app}\` | ${last(d)} |`),
    "",
  ];
  if (bugs.length > 0) lines.push("## Not approved", "", ...table(bugs, () => ""));
  if (agreed.length > 0) lines.push("## Approved", "", ...table(agreed, (d) => d.approved ?? ""));
  if (result.missing.length > 0) {
    lines.push("## In the design, not in the app", "", ...result.missing.map((p) => `- ${p}`), "");
  }
  if (result.extra.length > 0) {
    lines.push("## In the app, not in the design", "", ...result.extra.map((p) => `- ${p}`), "");
  }
  const skipped = Object.entries(notHere);
  if (skipped.length > 0) {
    lines.push("## Not compared in this state", "", ...skipped.map(([p, why]) => `- ${p}: ${why}`), "");
  }
  return lines.join("\n");
}

/** Write the report (and the app's own measurements) beside the captures. */
export function save(id: string, text: string, app: Record<string, Measured[]>): string {
  fs.mkdirSync(REPORT_DIR, { recursive: true });
  const file = path.join(REPORT_DIR, `${id}.md`);
  fs.writeFileSync(file, text);
  fs.writeFileSync(path.join(REPORT_DIR, `${id}.app.json`), JSON.stringify(app, null, 1));
  return file;
}

export function unapproved(result: Comparison): Difference[] {
  return collapse(result.differences).filter((d) => !d.approved);
}
