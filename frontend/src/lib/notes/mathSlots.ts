/**
 * In-place equation editing: the slot model behind the Notes editor's math.
 *
 * There is no LaTeX code box. An equation renders with KaTeX, and every brace
 * group in its source is wrapped so the rendered glyphs carry the source
 * OFFSET they came from (`data-pos`). Clicking a glyph therefore names a span
 * of the LaTeX, which is what makes "click the numerator and type" work —
 * including on groups that already have something in them.
 *
 * Ported from `designs/notes-graph.js` (`slotTex`, `matchClose`, `slotCtx`,
 * `insertTpl`, `nextBox`), which is the handoff's source of truth for this.
 * The logic is unchanged; it is lifted out of the DOM so it can be tested.
 */

/**
 * The index of the brace or bracket that closes the one at `open`, or -1.
 * Escaped characters (`\{`) are skipped, so `\{` never opens or closes a group.
 */
export function matchClose(tex: string, open: number): number {
  const o = tex[open];
  const c = o === "{" ? "}" : "]";
  let depth = 0;
  for (let j = open; j < tex.length; j += 1) {
    if (tex[j] === "\\") { j += 1; continue; }
    if (tex[j] === o) depth += 1;
    else if (tex[j] === c) { depth -= 1; if (depth === 0) return j; }
  }
  return -1;
}

/**
 * Commands whose argument is not math and must not be wrapped: wrapping the
 * body of `\text{…}` would render the markup as words, and wrapping a
 * `\begin{…}` environment name would break the environment outright.
 */
const NOWRAP = /\\(text|mathrm|operatorname|begin|end|htmlClass|htmlData|textbf|mathbf|mathit)\s*$/;

/**
 * `tex`, with every brace group wrapped so the rendered output carries where
 * it came from:
 *
 *  - an EMPTY group becomes a dashed slot box (`.mslot`) — somewhere to type;
 *  - a FILLED group becomes `.mgrp`, clickable and recursively wrapped, so a
 *    numerator that already has something in it is still editable in place.
 *
 * `offset` is where `tex` starts inside the whole equation, so the emitted
 * positions are absolute.
 */
export function slotTex(tex: string, offset = 0): string {
  let out = "";
  let i = 0;
  while (i < tex.length) {
    const ch = tex[i];

    if (ch === "\\") {
      // A control sequence is copied whole: its name must not be split.
      const m = tex.slice(i).match(/^\\([a-zA-Z]+|.)/);
      if (!m) { out += ch; i += 1; continue; }
      out += m[0];
      i += m[0].length;
      continue;
    }

    // `[` opens a group only as a root index: `\sqrt[3]{x}`, or an empty `[]`.
    const isRootIndex = ch === "[" && /\\sqrt\s*$/.test(tex.slice(0, i));
    const isEmptyBracket = ch === "[" && /^\[\s*\]/.test(tex.slice(i));

    if (ch === "{" || isRootIndex || isEmptyBracket) {
      const j = matchClose(tex, i);
      if (j < 0) { out += ch; i += 1; continue; }
      const inner = tex.slice(i + 1, j);
      const close = tex[j];
      const pos = offset + i + 1;
      if (!inner.trim()) {
        out += `${ch}\\htmlData{pos=${pos}}{\\htmlClass{mslot}{\\phantom{0}}}${close}`;
      } else if (NOWRAP.test(tex.slice(0, i))) {
        out += ch + inner + close;
      } else {
        out += `${ch}\\htmlData{pos=${pos}}{\\htmlClass{mgrp}{${slotTex(inner, pos)}}}${close}`;
      }
      i = j + 1;
      continue;
    }

    out += ch;
    i += 1;
  }
  return out;
}

/** Where each empty slot starts, in source order — what Tab walks through. */
export function slotList(raw: string): number[] {
  const out: number[] = [];
  const re = /\{\s*\}|\[\s*\]/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw))) out.push(m.index + 1);
  return out;
}

/** The span of source currently being edited. `root` means the whole equation. */
export interface MathCtx {
  start: number;
  end: number;
  root: boolean;
}

/**
 * The context for the group that starts at `pos`, or the whole equation when
 * `pos` does not name one. A group that already has something in it opens with
 * the caret at its END, so typing extends rather than replaces.
 */
export function slotCtx(raw: string, pos: number): { ctx: MathCtx; caret: number } {
  const rootCtx = { ctx: { start: 0, end: raw.length, root: true }, caret: raw.length };
  if (pos < 1 || !/[{[]/.test(raw[pos - 1] || "")) return rootCtx;
  const close = matchClose(raw, pos - 1);
  if (close < 0) return rootCtx;
  const filled = raw.slice(pos, close).trim().length > 0;
  return {
    ctx: { start: pos, end: close, root: false },
    caret: filled ? close - pos : 0,
  };
}

/**
 * Where Tab (or Shift+Tab) goes next.
 *
 * Inside a group, the next empty slot after it; from the root, the next one
 * after the caret. When there is none and we are inside a group, the caret
 * steps out past the group's closing brace — and past any empty groups that
 * immediately follow, so `\frac{a}{}` does not trap it between the two.
 * Returns null when there is nowhere left to go.
 */
export function nextBox(
  raw: string, ctx: MathCtx | null, caretInCtx: number, back = false,
): { ctx: MathCtx; caret: number } | null {
  const slots = slotList(raw);
  const cursor = ctx ? ctx.start + caretInCtx : raw.length;
  const from = ctx && !ctx.root ? (back ? ctx.start : ctx.end) : cursor;
  const target = back
    ? [...slots].reverse().find(p => p < from)
    : slots.find(p => p > from);

  if (target != null) return slotCtx(raw, target);

  if (ctx && !ctx.root) {
    const close = ctx.end + 1;
    const trailing = (raw.slice(close).match(/^(\{\s*\}|\[\s*\])+/) || [""])[0].length;
    return {
      ctx: { start: 0, end: raw.length, root: true },
      caret: Math.min(raw.length, close + trailing),
    };
  }
  return null;
}

/**
 * Insert a template (`\frac{}{}`, `^{}`, …) at the caret.
 *
 * Returns the new source, and where to put the caret next: the template's
 * first empty slot if it has one, otherwise just past what was inserted. A
 * space is added when a letter would otherwise run into the control sequence
 * before it (`\alpha` + `x` must not become `\alphax`).
 */
export function insertTpl(
  raw: string, ctx: MathCtx, selStart: number, selEnd: number, tpl: string,
): { raw: string; ctx: MathCtx; caret: number } {
  const value = raw.slice(ctx.start, ctx.end);
  const pad = /^[a-zA-Z]/.test(tpl) && /\\[a-zA-Z]+$/.test(value.slice(0, selStart)) ? " " : "";
  const next = value.slice(0, selStart) + pad + tpl + value.slice(selEnd);
  const nextRaw = raw.slice(0, ctx.start) + next + raw.slice(ctx.end);
  const nextCtx: MathCtx = { ...ctx, end: ctx.start + next.length };

  const inTpl = slotList(tpl);
  if (inTpl.length) {
    const abs = ctx.start + selStart + pad.length + inTpl[0];
    return { raw: nextRaw, ...slotCtx(nextRaw, abs) };
  }
  return { raw: nextRaw, ctx: nextCtx, caret: selStart + pad.length + tpl.length };
}

/**
 * Typing `/` after a term makes a fraction of it: `1/` becomes `\frac{1}{}`
 * with the caret in the denominator. Returns null when there is no term to
 * take — a bare `/` is just a slash.
 */
export function fractionAt(value: string, selStart: number): { term: string; from: number } | null {
  const m = value.slice(0, selStart).match(/([A-Za-z0-9.]+|\\[a-zA-Z]+)$/);
  if (!m) return null;
  return { term: m[1], from: selStart - m[1].length };
}

/**
 * Typing `/` builds a stacked fraction out of the term just typed, and drops
 * the caret into the denominator — the Desmos/MathQuill behaviour Bluebook
 * puts in front of students, so it is the one they already know.
 *
 * `3/4` becomes `\frac{3}{4}`, not `3/4`. With nothing before the caret to
 * before the caret to take as a numerator it opens an empty one.
 */
export function makeFraction(raw: string, caret: number): { raw: string; caret: number } {
  const term = fractionAt(raw, caret);
  const from = term ? term.from : caret;
  const num = term ? term.term : "";
  // Built from a code point rather than a literal backslash so the escaping
  // is unambiguous: the result holds a real TeX control sequence.
  const open = String.fromCharCode(92) + "frac{";
  const next = raw.slice(0, from) + open + num + "}{" + "}" + raw.slice(caret);
  // Just inside the empty denominator.
  return { raw: next, caret: from + open.length + num.length + 2 };
}

/**
 * Where Right Arrow goes when the caret sits at the end of a group.
 *
 * Desmos traps the caret inside a fraction or an exponent until you step out
 * of it, and Right is the step. From a numerator it moves into the
 * denominator (`\frac{a|}{b}` → `\frac{a}{|b}`); from the last group it
 * moves past the brace, back to the baseline. `null` means "nothing
 * structural here" and the caret should just move a character.
 */
export function exitRight(raw: string, caret: number): number | null {
  if (raw[caret] !== "}") return null;
  // `}{` is one group ending and the next beginning: step into the next.
  if (raw[caret + 1] === "{") return caret + 2;
  return caret + 1;
}

/**
 * The index of the brace or bracket that opens the one at `close`, or -1.
 * The mirror of `matchClose`, for walking a structure leftwards.
 */
export function matchOpen(tex: string, close: number): number {
  const c = tex[close];
  const o = c === "}" ? "{" : "[";
  let depth = 0;
  for (let j = close; j >= 0; j -= 1) {
    const escaped = j > 0 && tex[j - 1] === "\\";
    if (escaped) { j -= 1; continue; }
    if (tex[j] === c) depth += 1;
    else if (tex[j] === o) { depth -= 1; if (depth === 0) return j; }
  }
  return -1;
}

/** A whole structure in the source: the command, every argument group it
 *  owns, and what those groups hold. */
export interface MathSpan {
  start: number;
  end: number;
  /** The contents of its groups, run together — what survives deleting it. */
  inner: string;
}

/**
 * The structure that owns the group opening at `open`.
 *
 * It walks left over any earlier argument groups (`\frac{a}{b}` reached from
 * the denominator finds the numerator too), then over the command name or the
 * `^` / `_` in front of them, and right over every argument that follows. A
 * group with no command in front of it is its own structure.
 */
export function constructAt(raw: string, open: number): MathSpan | null {
  if (raw[open] !== "{" && raw[open] !== "[") return null;
  let first = open;
  for (;;) {
    const prev = raw[first - 1];
    if (prev !== "}" && prev !== "]") break;
    const o = matchOpen(raw, first - 1);
    if (o < 0) break;
    first = o;
  }

  const head = raw.slice(0, first);
  const cmd = head.match(/\\[a-zA-Z]+\s*$/) ?? head.match(/[\^_]$/);
  const start = first - (cmd ? cmd[0].length : 0);

  let end = first;
  const parts: string[] = [];
  while (raw[end] === "{" || raw[end] === "[") {
    const close = matchClose(raw, end);
    if (close < 0) break;
    parts.push(raw.slice(end + 1, close));
    end = close + 1;
  }
  if (end === first) return null;
  return { start, end, inner: parts.filter(p => p.trim()).join("") };
}

/**
 * What Backspace does, so the source is never left half a structure.
 *
 * Deleting one character at a time out of `\sqrt{}` leaves `\sqrt{` — source
 * KaTeX cannot read, which is what put a wall of red code in the line where
 * the maths had been (owner, 2026-12-22). So Backspace works on the
 * structure, the way MathQuill does inside Bluebook:
 *
 *  - just after a structure, it steps INSIDE it, at the end of its last group;
 *  - at the left edge inside one, the structure goes and its contents stay;
 *  - a control sequence goes whole, because `\pi` is one symbol, not three
 *    characters;
 *  - anything else is one character, as it is in the sentence around it.
 */
export function backspaceAt(raw: string, caret: number): { raw: string; caret: number } | null {
  if (caret <= 0) return null;
  const prev = raw[caret - 1];

  if (prev === "}" || prev === "]") return { raw, caret: caret - 1 };

  if (prev === "{" || prev === "[") {
    const span = constructAt(raw, caret - 1);
    if (!span) return { raw: raw.slice(0, caret - 1) + raw.slice(caret), caret: caret - 1 };
    return { raw: raw.slice(0, span.start) + span.inner + raw.slice(span.end), caret: span.start };
  }

  const cmd = raw.slice(0, caret).match(/\\[a-zA-Z]+ ?$/);
  if (cmd) {
    return { raw: raw.slice(0, caret - cmd[0].length) + raw.slice(caret), caret: caret - cmd[0].length };
  }
  return { raw: raw.slice(0, caret - 1) + raw.slice(caret), caret: caret - 1 };
}

/** The symbol palette: a label, and the LaTeX it inserts. */
export const SYMBOLS: [string, string][] = [
  ["a⁄b", "\\frac{}{}"], ["x²", "^{}"], ["xₙ", "_{}"], ["√", "\\sqrt{}"],
  ["ⁿ√", "\\sqrt[]{}"], ["( )", "\\left( {} \\right)"], ["|x|", "\\left| {} \\right|"],
  ["∑", "\\sum_{}^{} "], ["∫", "\\int_{}^{} "], ["lim", "\\lim_{{} \\to {}} "],
  ["v⃗", "\\vec{}"], ["x̄", "\\bar{}"],
  ["π", "\\pi "], ["θ", "\\theta "], ["λ", "\\lambda "], ["Δ", "\\Delta "],
  ["∞", "\\infty "], ["≈", "\\approx "], ["≠", "\\neq "], ["≤", "\\le "], ["≥", "\\ge "],
  ["±", "\\pm "], ["×", "\\times "], ["·", "\\cdot "], ["→", "\\to "], ["∂", "\\partial "],
  ["α", "\\alpha "], ["β", "\\beta "], ["μ", "\\mu "], ["σ", "\\sigma "],
  ["∈", "\\in "], ["°", "^{\\circ}"],
  // The keys a student reaches for most. They are on the keyboard too,
  // but the panel is where someone goes who is building an equation
  // rather than typing one, and leaving these out sent that person
  // looking through Greek letters for them (owner, 2026-12-22).
  ["+", "+"], ["−", "-"], ["=", "="],
];

/** How many of `SYMBOLS` are structures (the first grid); the rest are symbols. */
export const STRUCTURE_COUNT = 12;

/**
 * The palette's groups.
 *
 * One group is shown at a time, behind a row of tabs, rather than every
 * symbol at once. A flat sheet of everything is faster for someone who has
 * memorised where each glyph lives, and worse for everyone else: it fills
 * the page the student is trying to write on, and reads as a wall to scan.
 * Google Docs groups them for the same reason; the tabs keep the popover to
 * a couple of rows so it sits beside the writing instead of burying it.
 *
 * `Recent` answers the one real cost of grouping — hunting for the same
 * symbol through the same tab every time (see `RECENT_KEY`).
 */
/** Pick entries out of `SYMBOLS` by their label, so a group never restates
 *  a template and the two can never drift apart. */
const pick = (labels: string[]): [string, string][] =>
  labels.map(l => SYMBOLS.find(([label]) => label === l)).filter(Boolean) as [string, string][];

export const MATH_GROUPS: { id: string; label: string; items: [string, string][] }[] = [
  { id: "structures", label: "Structures", items: SYMBOLS.slice(0, STRUCTURE_COUNT) },
  { id: "greek", label: "Greek", items: pick(["π", "θ", "λ", "Δ", "α", "β", "μ", "σ"]) },
  { id: "relations", label: "Relations", items: pick(["=", "≈", "≠", "≤", "≥", "∈", "→"]) },
  { id: "operators", label: "Operators", items: pick(["+", "−", "±", "×", "·", "∂", "∞", "°"]) },
];

/** Where the last-used symbols are remembered, so the common ones stay one
 *  click away whichever tab they came from. */
export const RECENT_KEY = "sapling:mathRecent";

/** How many to keep. Enough to cover a session's working set, few enough to
 *  stay on one row. */
export const RECENT_MAX = 8;

/** The LaTeX of every symbol the palette offers, for resolving a remembered
 *  template back to its label. */
export const SYMBOL_LABEL: Record<string, string> = Object.fromEntries(
  SYMBOLS.map(([label, tpl]) => [tpl, label]),
);

/** What a palette button renders as, when a template's own LaTeX would not read. */
export const SYMBOL_PREVIEW: Record<string, string> = {
  "^{}": "x^{\\square}",
  "_{}": "x_{\\square}",
  "\\sqrt[]{}": "\\sqrt[n]{x}",
  "\\left( {} \\right)": "(\\,)",
  "\\left| {} \\right|": "|x|",
  "\\lim_{{} \\to {}} ": "\\lim",
  "\\vec{}": "\\vec{v}",
  "\\bar{}": "\\bar{x}",
  "\\sum_{}^{} ": "\\sum",
  "\\int_{}^{} ": "\\int",
  "\\frac{}{}": "\\frac{a}{b}",
  "\\sqrt{}": "\\sqrt{x}",
};

/** Unicode a student may paste or type, as the LaTeX it means. */
const TEXMAP: [RegExp, string][] = [
  [/−/g, "-"], [/λ/g, "\\lambda "], [/·/g, "\\cdot "], [/×/g, "\\times "],
  [/π/g, "\\pi "], [/θ/g, "\\theta "], [/Δ/g, "\\Delta "], [/∑/g, "\\sum "],
  [/∫/g, "\\int "], [/∞/g, "\\infty "], [/≈/g, "\\approx "], [/≠/g, "\\neq "],
  [/≤/g, "\\le "], [/≥/g, "\\ge "], [/±/g, "\\pm "], [/÷/g, "\\div "], [/→/g, "\\to "],
  [/²/g, "^2"], [/³/g, "^3"], [/√/g, "\\sqrt "], [/α/g, "\\alpha "], [/β/g, "\\beta "],
  [/μ/g, "\\mu "], [/σ/g, "\\sigma "], [/∂/g, "\\partial "], [/\bdet\b/g, "\\det"],
];

export function toTex(s: string): string {
  return TEXMAP.reduce((t, [re, v]) => t.replace(re, v), String(s || "").trim());
}
