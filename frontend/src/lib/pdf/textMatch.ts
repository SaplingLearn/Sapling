/**
 * Finding a phrase in a PDF page's text, with the boxes its words sit in.
 *
 * A PDF has no words, only runs of glyphs at positions: one heading can be
 * several runs, a word can be cut by a hyphen at a line's end, and a ligature
 * can be one character. So a page is flattened to its letters, each one
 * remembering which run it came from and what stood before it, and the phrase
 * is looked up in that. Case, spaces, hyphens and ligatures never matter.
 *
 * It answers with the phrase or with nothing. Two pieces of text far apart on
 * the page (a heading and a caption, two table cells) are never read as one
 * phrase, and a phrase never matches inside a longer word.
 */

export interface PageBox { x: number; y: number; w: number; h: number }

/** The parts of a pdf.js text item used here. */
export interface TextRun {
  str: string;
  /** [a, b, c, d, e, f]: the run's direction, height and origin in page space. */
  transform: number[];
  width: number;
  height: number;
  fontName?: string;
}

/** The parts of a pdf.js viewport at scale 1 used here. */
export interface PageFrame {
  width: number;
  height: number;
  /** Page space (origin bottom left, before rotation) to the drawn page. */
  transform: number[];
}

/** Where `str` starts and ends along its run, 0..1, up to character `index`. */
export type MeasureRun = (run: TextRun, str: string, index: number) => number;

/** What separates a letter from the one before it. */
enum Gap {
  None,
  /** A space, a hyphen or a line break: a phrase can run across it. */
  Soft,
  /** Another part of the page: a phrase cannot. */
  Hard,
}

interface Letter {
  /** Lower case, for comparing. */
  ch: string;
  /** As printed, for names too short to compare without their case. */
  raw: string;
  gap: Gap;
  run: number;
  line: number;
  /** Its place in the run's text. */
  at: number;
}

export interface PageText {
  runs: TextRun[];
  /** Each run's text after ligatures are taken apart. */
  strs: string[];
  letters: Letter[];
  /** The letters' `ch`, joined: what a phrase is searched in. */
  flat: string;
}

const SPACE = /\s/u;
const HYPHEN = /[\p{Pd}\u2212\u00AD]/u;
const LOWER = /\p{Ll}/u;
/** `+` and `#` count, so "C" is not found in "C++" or "C#". */
const WORD = /[\p{L}\p{N}\p{M}_+#]/u;

/** One UTF-16 unit per letter in `flat`, so an index there is one here. */
function lowered(ch: string): string {
  if (/[\u2018\u2019\u02BC]/.test(ch)) return "'";
  if (/[\u201C\u201D]/.test(ch)) return '"';
  const low = ch.toLowerCase();
  return low.length === ch.length ? low : ch;
}

interface RunFrame { x: number; y: number; dir: [number, number]; up: [number, number]; h: number }

function frameOf(run: TextRun): RunFrame {
  const [a, b, c, d, e, f] = run.transform;
  const along = Math.hypot(a, b) || 1;
  const tall = Math.hypot(c, d) || run.height || along;
  const dir: [number, number] = [a / along, b / along];
  const up: [number, number] = c || d ? [c / tall, d / tall] : [-dir[1], dir[0]];
  return { x: e, y: f, dir, up, h: run.height || tall };
}

/** How the next run follows the last one: on its line, on the next, or elsewhere. */
function follow(prev: TextRun, next: TextRun): { gap: Gap; newLine: boolean } {
  const p = frameOf(prev);
  const n = frameOf(next);
  if (p.dir[0] * n.dir[0] + p.dir[1] * n.dir[1] < 0.98) return { gap: Gap.Hard, newLine: true };
  const dx = n.x - p.x;
  const dy = n.y - p.y;
  const down = -(dx * p.up[0] + dy * p.up[1]);
  const along = dx * p.dir[0] + dy * p.dir[1] - prev.width;
  const h = Math.max(p.h, n.h);
  if (Math.abs(down) < h * 0.6) {
    // A tab's width or more, or back over what was drawn: another cell.
    return { gap: along > h * 2.5 || along < -h ? Gap.Hard : Gap.None, newLine: false };
  }
  const sameSize = h / Math.max(0.01, Math.min(p.h, n.h)) < 1.5;
  return { gap: down > 0 && down < h * 2.2 && sameSize ? Gap.Soft : Gap.Hard, newLine: true };
}

export function readPage(items: ReadonlyArray<TextRun | { type: string }>): PageText {
  const runs: TextRun[] = [];
  const strs: string[] = [];
  const letters: Letter[] = [];
  let gap = Gap.Hard;
  let line = 0;
  let hyphen = false;
  let last: TextRun | null = null;

  for (const item of items) {
    if (!("str" in item)) continue;
    const str = item.str.normalize("NFKC");
    if (!str.trim()) {
      gap = Math.max(gap, Gap.Soft);
      continue;
    }
    let brokenWord = false;
    if (last) {
      const next = follow(last, item);
      if (next.newLine) line++;
      gap = Math.max(gap, next.gap);
      brokenWord = next.newLine && hyphen && gap === Gap.Soft;
    }
    last = item;
    const run = runs.push(item) - 1;
    strs.push(str);
    let at = 0;
    for (const ch of str) {
      const start = at;
      at += ch.length;
      if (SPACE.test(ch)) { gap = Math.max(gap, Gap.Soft); continue; }
      if (HYPHEN.test(ch) && letters.length) {
        // " - " is a dash, not a word cut in two.
        hyphen = gap === Gap.None;
        gap = Math.max(gap, Gap.Soft);
        continue;
      }
      // "recur-" then "sive" on the next line is one word.
      if (brokenWord && LOWER.test(ch)) gap = Gap.None;
      const low = lowered(ch);
      for (let u = 0; u < low.length; u++) {
        letters.push({ ch: low[u], raw: ch[u], gap: u ? Gap.None : gap, run, line, at: start });
      }
      gap = Gap.None;
      hyphen = false;
      brokenWord = false;
    }
  }
  return { runs, strs, letters, flat: letters.map(l => l.ch).join("") };
}

/** The phrase as a page's letters are stored. */
function flatten(text: string): { flat: string; raw: string } {
  let flat = "";
  let raw = "";
  for (const ch of text.normalize("NFKC")) {
    if (SPACE.test(ch) || HYPHEN.test(ch)) continue;
    flat += lowered(ch);
    raw += ch;
  }
  return { flat, raw };
}

/** True when a word starts at `i` (or the text ends there). */
function wordStarts(letters: Letter[], i: number): boolean {
  if (i <= 0 || i >= letters.length || letters[i].gap !== Gap.None) return true;
  return !(WORD.test(letters[i - 1].ch) && WORD.test(letters[i].ch));
}

/** The first place the phrase stands as whole words, or null. */
export function matchLetters(page: PageText, text: string): { from: number; to: number } | null {
  const { flat, raw } = flatten(text);
  if (!flat || !WORD.test(flat)) return null;
  for (let from = page.flat.indexOf(flat); from >= 0; from = page.flat.indexOf(flat, from + 1)) {
    const to = from + flat.length;
    if (!wordStarts(page.letters, from) || !wordStarts(page.letters, to)) continue;
    const hit = page.letters.slice(from, to);
    if (hit.some((l, i) => i > 0 && l.gap === Gap.Hard)) continue;
    // "R" or "Go": without its case, any variable or verb would do.
    if (flat.length <= 2 && hit.map(l => l.raw).join("") !== raw) continue;
    return { from, to };
  }
  return null;
}

/**
 * Everywhere the text stands on a page, for a student who is still typing it:
 * inside words too. Where a space is typed, the page has a space, a hyphen or
 * a line break, so "art is" is not found in "artist".
 */
export function matchEvery(page: PageText, text: string): { from: number; to: number }[] {
  const typed = text.trim().normalize("NFKC");
  const { flat } = flatten(typed);
  if (!flat) return [];
  const cuts: boolean[] = [];
  let cut = false;
  for (const ch of typed) {
    if (SPACE.test(ch) || HYPHEN.test(ch)) { cut = true; continue; }
    for (let u = 0; u < lowered(ch).length; u++) cuts.push(u === 0 && cut);
    cut = false;
  }
  const hits: { from: number; to: number }[] = [];
  for (let from = page.flat.indexOf(flat); from >= 0; from = page.flat.indexOf(flat, from + 1)) {
    const same = cuts.every((c, i) => i === 0 || page.letters[from + i].gap === (c ? Gap.Soft : Gap.None));
    if (same && from >= (hits.at(-1)?.to ?? 0)) hits.push({ from, to: from + flat.length });
  }
  return hits;
}

/** With nothing to measure with, every character is as wide as the next. */
export const evenWidths: MeasureRun = (_run, str, index) => index / Math.max(1, str.length);

/** The share of a run's height above and below its baseline that is marked. */
const ASCENT = 0.92;
const DESCENT = 0.24;

interface Edges { x0: number; y0: number; x1: number; y1: number }

/** The page box around part of a run, in the drawn page's own units. */
function edgesOf(run: TextRun, start: number, end: number, frame: PageFrame): Edges {
  const f = frameOf(run);
  const [a, b, c, d, e, g] = frame.transform;
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of [start, end]) {
    for (const r of [ASCENT, -DESCENT]) {
      const px = f.x + f.dir[0] * run.width * s + f.up[0] * f.h * r;
      const py = f.y + f.dir[1] * run.width * s + f.up[1] * f.h * r;
      xs.push(a * px + c * py + e);
      ys.push(b * px + d * py + g);
    }
  }
  return { x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys) };
}

const clamp01 = (n: number) => Math.min(1, Math.max(0, n));

/** One box per line the phrase spans, as fractions of the page. */
export function boxesFor(
  page: PageText, hit: { from: number; to: number }, frame: PageFrame, measure: MeasureRun = evenWidths,
): PageBox[] {
  const lines = new Map<number, Edges>();
  for (let i = hit.from; i < hit.to;) {
    const { run, line } = page.letters[i];
    let j = i;
    while (j + 1 < hit.to && page.letters[j + 1].run === run) j++;
    const str = page.strs[run];
    const endAt = page.letters[j].at + (page.letters[j].raw.length || 1);
    const edges = edgesOf(
      page.runs[run], measure(page.runs[run], str, page.letters[i].at), measure(page.runs[run], str, endAt), frame,
    );
    const had = lines.get(line);
    lines.set(line, had ? {
      x0: Math.min(had.x0, edges.x0), y0: Math.min(had.y0, edges.y0),
      x1: Math.max(had.x1, edges.x1), y1: Math.max(had.y1, edges.y1),
    } : edges);
    i = j + 1;
  }
  return [...lines.values()].map(({ x0, y0, x1, y1 }) => {
    const x = clamp01(x0 / frame.width);
    const y = clamp01(y0 / frame.height);
    return { x, y, w: clamp01(x1 / frame.width) - x, h: clamp01(y1 / frame.height) - y };
  });
}
