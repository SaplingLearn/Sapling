/**
 * LaTeX's own math delimiters, as the dollar ones remark-math reads.
 *
 * remark-math knows `$…$` and `$$…$$` only, so a model that writes `\(x^2\)`
 * or `\[ … \]` shows its source. `normalizeMathDelimiters` runs on a message
 * before the markdown is parsed (MarkdownChat.tsx) and rewrites
 *
 *   \( … \)   to   $…$
 *   \[ … \]   to   $$…$$ on one line
 *   $$ … $$   over several lines, with a fence that shares its line with the
 *             math, to the same one line. remark-math reads the rest of the
 *             line `$$\begin{bmatrix}` opens as the block's info string, drops
 *             it, and runs the block to the end of the message.
 *
 * One line, because a `$$` pair inside a line is the one form that means the
 * same thing wherever it stands (a paragraph, a list item, a table cell);
 * `remarkDollarDisplayMath` (displayMath.ts) then has it drawn as display
 * math. TeX reads a line break inside math as a space, so nothing is lost.
 *
 * Left exactly as written: fenced and indented code (a fence after a list
 * marker or a `>` too), inline code spans, an escaped backslash before a
 * bracket (`\\[2pt]` ends a matrix row, `\\(` is a regex in prose), an
 * opener with no closer in its paragraph (a fence ends a paragraph, and a
 * closer inside a TeX `%` comment does not close: KaTeX reads `%` as TeX
 * does), an opener whose math would hold a `$`, a backtick or another opener,
 * a `$$` block whose fences stand alone on their lines (remark-math reads that
 * one itself), math over several lines of a block quote, and what is not
 * prose: `$…$` math the source already holds, link destinations and titles,
 * link reference definitions, autolinks, bare URLs and HTML tags.
 *
 * A dollar this writes never pairs with one the source wrote: an opener after
 * an unpaired `$` (a currency sign, say) in its paragraph stays as written, as
 * does a `\[` after an unpaired `$$`, since remark-math would close the old one
 * with the new one.
 *
 * `\[` and `\(` are also how Markdown escapes a bracket, and this renderer
 * draws study guides, quiz answers and flashcards too. Two rules keep an
 * escaped bracket in prose as Markdown reads it:
 *
 *   - An opener directly after a letter, a digit, `]` or `)` is not math:
 *     `arr\[i\]`, `f\(x\)`, `x\[0\]\[1\]`. Math starts a line or follows a
 *     space or other punctuation (or a formula this function just wrote).
 *   - A `\[…\]` on one line whose body is a reference, not math, stays:
 *     nothing but runs of letters and digits, one of them (`1`, `S1`, `a`,
 *     `sic`) or a list joined by commas or semicolons (`1, 2`), or a range
 *     written tight between runs that hold a digit (`1-3`). Math has an
 *     operator, a command, a script, or two tokens side by side. `\(…\)` has
 *     no such test: `\(x\)` is the commonest formula a model writes.
 *
 * One pass, and no regular expression runs over the text (the only pattern
 * tests one character, read as a whole code point): every character is read a
 * bounded number of times, so a long unclosed opener costs what its length
 * costs. The result holds nothing this function would rewrite again.
 */

const isSpace = (c: string | undefined): boolean => c === " " || c === "\t" || c === "\r";

/** The index of the line break that ends the line `from` is on (the text's length on the last line). */
function lineEnd(src: string, from: number): number {
  const at = src.indexOf("\n", from);
  return at === -1 ? src.length : at;
}

/** Whether nothing but spaces stands in `src[from, to)`. */
function blankBetween(src: string, from: number, to: number): boolean {
  for (let k = from; k < to; k++) if (!isSpace(src[k])) return false;
  return true;
}

/** Whether the line starting at `from` is blank, or past the end: a paragraph ends before it. */
function blankLineAt(src: string, from: number): boolean {
  let k = from;
  while (isSpace(src[k])) k++;
  return k >= src.length || src[k] === "\n";
}

/** How many times `ch` repeats from `at`. */
function runLength(src: string, at: number, ch: string): number {
  let k = at;
  while (src[k] === ch) k++;
  return k - at;
}

/** The width of the list marker at `at` with the spaces after it ("- ", "12. "), or 0. */
function listMarkerWidth(src: string, at: number, end: number): number {
  let mark = 0;
  if (src[at] === "-" || src[at] === "*" || src[at] === "+") {
    mark = 1;
  } else {
    let digits = 0;
    while (digits < 9 && src[at + digits] >= "0" && src[at + digits] <= "9") digits++;
    if (digits > 0 && (src[at + digits] === "." || src[at + digits] === ")")) mark = digits + 1;
  }
  if (mark === 0) return 0;
  let spaces = 0;
  while (at + mark + spaces < end && isSpace(src[at + mark + spaces])) spaces++;
  if (spaces === 0) return at + mark === end ? mark + 1 : 0;
  return mark + (spaces > 4 ? 1 : spaces);
}

/** The length of the run of three or more backticks or tildes at `at` that could open a fence, or 0. */
function fenceRun(src: string, at: number): number {
  const ch = src[at];
  if (ch !== "`" && ch !== "~") return 0;
  const length = runLength(src, at, ch);
  return length >= 3 ? length : 0;
}

/** Whether the line after the line break at `nl` ends the paragraph before
 *  it: it is blank, or it opens a fence (after any indent, `>` and list
 *  markers). Where it cannot tell, it says yes: the opener stays as written. */
function paragraphEndsAfter(src: string, nl: number): boolean {
  if (blankLineAt(src, nl + 1)) return true;
  let k = nl + 1;
  for (;;) {
    while (isSpace(src[k]) || src[k] === ">") k++;
    const marker = listMarkerWidth(src, k, src.length);
    if (marker === 0) return fenceRun(src, k) > 0;
    k += marker;
  }
}

/** The backslash of the `\)` or `\]` that closes TeX math opened before
 *  `from`, or -1: the paragraph ended first, or the math would hold something
 *  the dollar form cannot (see the file comment). A closer inside a TeX
 *  comment (`%` to the end of the line) does not close. */
function closeOfTexMath(src: string, from: number, closer: ")" | "]"): number {
  let comment = false;
  for (let j = from; j < src.length; j++) {
    const c = src[j];
    if (c === "$" || c === "`") return -1;
    if (c === "\n") {
      if (paragraphEndsAfter(src, j)) return -1;
      comment = false;
      continue;
    }
    if (comment) continue;
    if (c === "%") {
      comment = true;
      continue;
    }
    if (c !== "\\") continue;
    const next = src[j + 1];
    if (next === closer) return j;
    if (next === "(" || next === "[" || next === ")" || next === "]") return -1;
    // `$…$` ends at its first `$`, escaped or not; `$$…$$` only at a pair.
    if (next === "$" && closer === ")") return -1;
    if (next !== "\n") j++; // a pair: `\\`, `\{`, `\$`
  }
  return -1;
}

/** The `$$` that closes a `$$` opened before `from`, in the same paragraph, or
 *  -1. Where remark-math closes it: a `$$` in a TeX comment closes it too. */
function closeOfDollars(src: string, from: number): number {
  for (let j = from; j < src.length; j++) {
    const c = src[j];
    if (c === "\n" && paragraphEndsAfter(src, j)) return -1;
    if (c === "\\" && src[j + 1] !== "\n") j++;
    if (c !== "$") continue;
    const run = runLength(src, j, "$");
    if (run === 2) return j;
    j += run - 1;
  }
  return -1;
}

/** A letter or a digit, in any script. It tests one character: nothing to backtrack over. */
const WORD_CHAR = /[\p{L}\p{N}]/u;

const isDigit = (c: string): boolean => c >= "0" && c <= "9";

/** The character at `at`, a whole code point (`𝑥` is two UTF-16 units). */
function charAt(text: string, at: number): string {
  return String.fromCodePoint(text.codePointAt(at) ?? 0);
}

/** The character that ends just before `at`, a whole code point. */
function charBefore(src: string, at: number): string {
  const low = src.charCodeAt(at - 1);
  const high = src.charCodeAt(at - 2);
  const pair = low >= 0xdc00 && low <= 0xdfff && high >= 0xd800 && high <= 0xdbff;
  return src.slice(pair ? at - 2 : at - 1, at);
}

/** Whether the code point at `at` in `text` is a letter or a digit. */
const wordAt = (text: string, at: number): boolean => WORD_CHAR.test(charAt(text, at));

/** Whether the body of a `\[…\]` reads as a reference or an index and not as
 *  math (the second rule of the file comment). */
function citationLike(body: string): boolean {
  if (body.includes("\n")) return false; // a reference does not run over lines
  const text = body.trim();
  let rangeEnd = false; // the run being read closes a range: it must hold a digit
  let k = 0;
  while (k < text.length) {
    const start = k;
    let hasDigit = false;
    for (; k < text.length && wordAt(text, k); k += charAt(text, k).length) hasDigit ||= isDigit(text[k]);
    // no run where one must stand (an operator, a command, "-1"), or "1-b"
    if (k === start || (rangeEnd && !hasDigit)) return false;
    rangeEnd = false;
    if (k === text.length) return true;
    if (text[k] === "-" || text[k] === "–") {
      if (!hasDigit) return false; // "a-b", "n-1": a difference
      rangeEnd = true;
      k++;
      continue;
    }
    while (isSpace(text[k])) k++;
    if (text[k] !== "," && text[k] !== ";") return false; // "x = 1", "x^2", two tokens side by side
    k++;
    while (isSpace(text[k])) k++;
  }
  return true;
}

/** A line of math without its TeX comment (`%` to the end of the line). */
function withoutComment(line: string): string {
  for (let k = 0; k < line.length; k++) {
    if (line[k] === "\\") k++;
    else if (line[k] === "%") return line.slice(0, k);
  }
  return line;
}

/** Math written over several lines, as one line. */
function onOneLine(math: string): string {
  if (!math.includes("\n")) return math.trim();
  return math
    .split("\n")
    .map((line) => withoutComment(line).trim())
    .filter(Boolean)
    .join(" ");
}

/** Whether `src[at, end)` is a thematic break (`***`, `- - -`, `___`), not list items. */
function thematicBreak(src: string, at: number, end: number): boolean {
  const ch = src[at];
  if (ch !== "*" && ch !== "-" && ch !== "_") return false;
  let count = 0;
  for (let k = at; k < end; k++) {
    if (src[k] === ch) count++;
    else if (!isSpace(src[k])) return false;
  }
  return count >= 3;
}

interface Line {
  /** Code, a fence line or a blank line: nothing on it is read. */
  opaque: boolean;
  /** Its line break. */
  end: number;
  /** Where its text starts: past the indent, a `>` and a list marker. */
  content: number;
  /** Inside a block quote. */
  quoted: boolean;
  /** It opens a list item: a new paragraph. */
  item: boolean;
}

/** Which lines are code. Markdown's block rules, as far as this needs them:
 *  fences, code by indentation (four columns past the list item it is in,
 *  after a blank line), list items and block quotes. Where it cannot tell, a
 *  line counts as code and stays as written. */
class Blocks {
  private fence: { ch: string; length: number } | null = null;
  private afterBlank = true;
  private afterCode = false;
  /** The content column of each open list item, outermost first. */
  private readonly items: number[] = [];

  constructor(private readonly src: string) {}

  enter(start: number): Line {
    const { src } = this;
    const end = lineEnd(src, start);
    let k = start;
    let col = 0;
    let quoted = false;
    for (; k < end; k++) {
      if (src[k] === ">") quoted = true;
      else if (!isSpace(src[k])) break;
      col += src[k] === "\t" ? 4 - (col % 4) : 1;
    }
    const opaque: Line = { opaque: true, end, content: k, quoted, item: false };
    if (this.fence) {
      if (this.closesFence(k, end)) this.fence = null;
      return opaque;
    }
    if (k === end) {
      this.afterBlank = true;
      return opaque;
    }
    while (this.items.length > 0 && col < this.items[this.items.length - 1]) this.items.pop();
    const base = this.items[this.items.length - 1] ?? 0;
    const indentedCode = col - base >= 4 && (this.afterBlank || this.afterCode);
    this.afterBlank = false;
    this.afterCode = indentedCode;
    if (indentedCode || thematicBreak(src, k, end)) return opaque;
    const open = this.openItems(k, col, end);
    if (this.opensFence(open.content, end)) return opaque;
    return { opaque: false, end, content: open.content, quoted: quoted || open.quoted, item: open.item };
  }

  /** Past the list markers at `at` (column `col`), and a `>` inside an item
   *  ("- > text"); each marker opens an item. */
  private openItems(at: number, col: number, end: number): { content: number; quoted: boolean; item: boolean } {
    const { src } = this;
    let k = at;
    let quoted = false;
    let item = false;
    for (;;) {
      const marker = listMarkerWidth(src, k, end);
      if (marker > 0) {
        col += marker;
        this.items.push(col);
        k = Math.min(k + marker, end);
        item = true;
        continue;
      }
      if (!item || src[k] !== ">") return { content: k, quoted, item };
      quoted = true;
      k++;
      col++;
      if (isSpace(src[k])) {
        k++;
        col++;
      }
    }
  }

  private opensFence(at: number, end: number): boolean {
    const ch = this.src[at];
    const length = fenceRun(this.src, at);
    if (length === 0) return false;
    // a backtick fence's info string holds no backtick (that is a code span)
    if (ch === "`" && this.src.slice(at + length, end).includes("`")) return false;
    this.fence = { ch, length };
    return true;
  }

  private closesFence(at: number, end: number): boolean {
    const fence = this.fence;
    if (!fence || this.src[at] !== fence.ch) return false;
    const length = runLength(this.src, at, fence.ch);
    return length >= fence.length && blankBetween(this.src, at + length, end);
  }
}

/** Where each run of `ch` in a paragraph stands, by its length: a code span
 *  (a backtick run) or `$…$` math (a dollar run) closes at the next run as
 *  long as the one that opened it, escaped or not. Indexed once per paragraph,
 *  so a ladder of unclosed runs is still read once. */
class Runs {
  private until = -1;
  private runs = new Map<number, number[]>();
  private next = new Map<number, number>();

  constructor(
    private readonly src: string,
    private readonly ch: "`" | "$",
  ) {}

  /** The run of `length` at or after `from` in its paragraph, or -1. */
  closer(from: number, length: number): number {
    if (from >= this.until) this.index(from);
    const at = this.runs.get(length);
    if (!at) return -1;
    let n = this.next.get(length) ?? 0;
    while (n < at.length && at[n] < from) n++;
    this.next.set(length, n);
    return n < at.length ? at[n] : -1;
  }

  private index(from: number): void {
    const { src, ch } = this;
    this.runs = new Map();
    this.next = new Map();
    let j = from;
    for (; j < src.length; j++) {
      if (src[j] === "\n" && paragraphEndsAfter(src, j)) break;
      if (src[j] !== ch) continue;
      const length = runLength(src, j, ch);
      const at = this.runs.get(length);
      if (at) at.push(j);
      else this.runs.set(length, [j]);
      j += length - 1;
    }
    this.until = j;
  }
}

/** The first index of a character at or after a position, remembered: asked
 *  from a position that only moves forward, it reads each character once. */
class NextIndex {
  private readonly memo = new Map<string, { from: number; at: number }>();

  constructor(private readonly src: string) {}

  /** The first `ch` at or after `from`, or the text's length. */
  of(ch: string, from: number): number {
    const { src } = this;
    const m = this.memo.get(ch);
    if (m && from >= m.from && from <= m.at) return m.at;
    if (m && from < m.from) {
      for (let k = from; k < m.from; k++) if (src[k] === ch) return k;
      return m.at;
    }
    const found = src.indexOf(ch, from);
    const at = found === -1 ? src.length : found;
    this.memo.set(ch, { from, at });
    return at;
  }
}

const ASCII_LETTER = /[A-Za-z]/;

/** Whether a bare URL's scheme or `www.` starts at `at` (http, then an optional s, then ://). */
function urlStart(src: string, at: number): boolean {
  if (src.startsWith("www.", at)) return true;
  if (!src.startsWith("http", at)) return false;
  return src.startsWith("://", src[at + 4] === "s" ? at + 5 : at + 4);
}

/** What the source holds that is not prose, so no delimiter in it is math:
 *  link destinations and titles, reference definitions, autolinks and HTML
 *  tags, bare URLs. Each returns where the text after it starts. */
class NotProse {
  private readonly next: NextIndex;

  constructor(private readonly src: string) {
    this.next = new NextIndex(src);
  }

  /** `from` past a `>` before any `<` or line break, or -1. */
  private angleEnd(from: number): number {
    const gt = this.next.of(">", from);
    return gt < this.next.of("<", from) && gt < this.next.of("\n", from) ? gt + 1 : -1;
  }

  /** The destination and title of an inline link whose `(` is at `open - 1`. */
  linkEnd(open: number): number {
    const { src } = this;
    let j = open;
    while (isSpace(src[j])) j++;
    j = this.destinationEnd(j);
    let k = j;
    while (isSpace(src[k])) k++;
    const titled = k > j ? this.titleEnd(k) : -1;
    return titled === -1 ? j : titled;
  }

  /** A link destination at `at`: `<…>` on one line, or a run with no space
   *  whose parentheses balance (an escaped one does not count). */
  private destinationEnd(at: number): number {
    const { src } = this;
    if (src[at] === "<") return this.angleEnd(at + 1) === -1 ? at + 1 : this.angleEnd(at + 1);
    let depth = 0;
    let j = at;
    for (; j < src.length; j++) {
      const c = src[j];
      if (isSpace(c) || c === "\n") break;
      if (c === "\\" && src[j + 1] !== undefined && src[j + 1] !== "\n") j++;
      else if (c === "(") depth++;
      else if (c === ")" && depth-- === 0) break;
    }
    return j;
  }

  /** A link title at `at` ("…", '…' or (…) on one line), or -1. */
  private titleEnd(at: number): number {
    const open = this.src[at];
    const close = open === '"' || open === "'" ? open : open === "(" ? ")" : "";
    if (!close) return -1;
    const end = this.next.of(close, at + 1);
    return end < this.next.of("\n", at + 1) ? end + 1 : -1;
  }

  /** A link reference definition on the line whose text starts at `at`
   *  (`[label]: destination "title"`), to its line break, or -1. A footnote
   *  (`[^1]: …`) is prose. */
  definitionEnd(at: number): number {
    const { src } = this;
    if (src[at + 1] === "^") return -1;
    let j = at + 1;
    for (; j < src.length && src[j] !== "]"; j++) {
      if (src[j] === "\n" || src[j] === "[") return -1;
      if (src[j] === "\\" && src[j + 1] !== "\n") j++;
    }
    if (src[j + 1] !== ":") return -1;
    let k = j + 2;
    while (isSpace(src[k])) k++;
    const dest = this.destinationEnd(k);
    k = dest;
    while (isSpace(src[k])) k++;
    const titled = k > dest ? this.titleEnd(k) : -1;
    if (titled !== -1) k = titled;
    while (isSpace(src[k])) k++;
    return k >= src.length || src[k] === "\n" ? k : -1;
  }

  /** An autolink or an HTML tag whose `<` is at `at` (`<https://…>`,
   *  `<a href="…">`, `</b>`, `<!-- … -->`), on one line, or -1. */
  tagEnd(at: number): number {
    const c = this.src[at + 1];
    if (c === undefined) return -1;
    if (c !== "/" && c !== "!" && c !== "?" && !ASCII_LETTER.test(c)) return -1;
    return this.angleEnd(at + 1);
  }

  /** A bare URL (GFM's autolink literal) at `at`, to the next space or `<`, or -1. */
  urlEnd(at: number): number {
    const { src } = this;
    if (!urlStart(src, at)) return -1;
    if (at > 0 && WORD_CHAR.test(charBefore(src, at))) return -1;
    let j = at;
    while (j < src.length && !isSpace(src[j]) && src[j] !== "\n" && src[j] !== "<") j++;
    return j;
  }
}

class Normalizer {
  private out = "";
  /** How far the source has been copied into `out`. */
  private copied = 0;
  private line: Line = { opaque: false, end: 0, content: 0, quoted: false, item: false };
  private readonly blocks: Blocks;
  private readonly ticks: Runs;
  private readonly dollarRuns: Runs;
  private readonly notProse: NotProse;
  /** Where the last `$…$` or `$$…$$` the source closed ends. */
  private mathEnd = -1;
  /** The paragraph holds a `$` (or a `$$`) that nothing closes: a `$` (or `$$`)
   *  written after it would close it. */
  private loneDollar = false;
  private loneDollars = false;

  constructor(private readonly src: string) {
    this.blocks = new Blocks(src);
    this.ticks = new Runs(src, "`");
    this.dollarRuns = new Runs(src, "$");
    this.notProse = new NotProse(src);
  }

  run(): string {
    const { src } = this;
    let i = 0;
    while (i < src.length) {
      if (i === 0 || src[i - 1] === "\n") {
        i = this.enterLine(i);
        if (i !== this.line.content || this.line.opaque) continue;
      }
      const c = src[i];
      if (c === "\\") i = this.backslash(i);
      else if (c === "`") i = this.codeSpan(i);
      else if (c === "$") i = this.dollars(i);
      else i = this.other(i);
    }
    return this.copied === 0 ? src : this.out + src.slice(this.copied);
  }

  /** Read the line that starts at `start`; where to go on: past it when
   *  nothing on it is read, else where its text starts. */
  private enterLine(start: number): number {
    const line = this.blocks.enter(start);
    if (line.opaque || line.item || this.line.opaque) {
      this.loneDollar = false; // a new paragraph
      this.loneDollars = false;
    }
    this.line = line;
    if (line.opaque) return line.end + 1;
    if (this.src[line.content] !== "[") return line.content;
    const end = this.notProse.definitionEnd(line.content);
    return end === -1 ? line.content : end;
  }

  private other(i: number): number {
    const { src } = this;
    const c = src[i];
    let end = -1;
    if (c === "]" && src[i + 1] === "(") end = this.notProse.linkEnd(i + 2);
    else if (c === "<") end = this.notProse.tagEnd(i);
    else if (c === "h" || c === "w") end = this.notProse.urlEnd(i);
    return end === -1 ? i + 1 : end;
  }

  private backslash(i: number): number {
    const next = this.src[i + 1];
    if (next === "(" && !this.loneDollar && this.opensMath(i)) return this.texMath(i, ")");
    if (next === "[" && !this.loneDollars && this.opensMath(i)) return this.texMath(i, "]");
    // a pair (`\\`, `\$`, an escaped bracket or backtick); a line break stays a line start
    return next === undefined || next === "\n" ? i + 1 : i + 2;
  }

  /** Whether a `\(` or `\[` at `open` stands where math can start (the first
   *  rule of the file comment): not directly after a letter, a digit, `]` or
   *  `)`. A formula just written before it counts as math, not as its `)`. */
  private opensMath(open: number): boolean {
    if (open === this.copied) return true; // the start of the text, or right after a formula
    const before = charBefore(this.src, open);
    return before !== "]" && before !== ")" && !WORD_CHAR.test(before);
  }

  private texMath(open: number, closer: ")" | "]"): number {
    const { src } = this;
    const close = closeOfTexMath(src, open + 2, closer);
    if (close === -1) return open + 2;
    if (closer === "]" && citationLike(src.slice(open + 2, close))) return open + 2;
    return this.rewrite(open, close, closer === ")" ? "$" : "$$") ? close + 2 : open + 2;
  }

  private codeSpan(i: number): number {
    const length = runLength(this.src, i, "`");
    const close = this.ticks.closer(i + length, length);
    return close === -1 ? i + length : close + length;
  }

  /** A run of dollars: math the source wrote, read past as remark-math reads
   *  it (a `$$…$$` over several lines put on one), or one nothing closes. */
  private dollars(i: number): number {
    const { src } = this;
    const run = runLength(src, i, "$");
    if (run === 2 && i === this.line.content && blankBetween(src, i + 2, lineEnd(src, i))) return this.endOfDollarBlock(i);
    const close = run === 2 ? closeOfDollars(src, i + 2) : this.dollarRuns.closer(i + run, run);
    if (close === -1) {
      if (run === 1) this.loneDollar = true;
      if (run === 2) this.loneDollars = true;
      return i + run;
    }
    if (run === 2 && src.slice(i + 2, close).includes("\n")) this.rewrite(i, close, "$$");
    this.mathEnd = close + run;
    return close + run;
  }

  /** The end of the block a `$$` alone on its line opens, as remark-math reads
   *  it: the line break after the next line of only `$$`, or the text's end. */
  private endOfDollarBlock(open: number): number {
    const { src } = this;
    let end = lineEnd(src, open);
    while (end < src.length) {
      const start = end + 1;
      end = lineEnd(src, start);
      let k = start;
      while (k < end && (isSpace(src[k]) || src[k] === ">")) k++;
      const run = runLength(src, k, "$");
      if (run >= 2 && blankBetween(src, k + run, end)) return end;
    }
    return src.length;
  }

  /** `src[open, close + 2)`, a delimiter pair around math, as `fence` around
   *  the math on one line. False, and nothing written, when there is no math
   *  or it runs over several lines of a block quote (their `>` is in it). */
  private rewrite(open: number, close: number, fence: "$" | "$$"): boolean {
    const { src } = this;
    const body = src.slice(open + 2, close);
    if (this.line.quoted && body.includes("\n")) return false;
    const math = onOneLine(body);
    if (!math) return false;
    const end = close + 2;
    // a `$` touching the fence would join it: `$a$$b$` is one formula
    const before = this.endsWithDollar(open) ? " " : "";
    const after = src[end] === "$" ? " " : "";
    // nor may math that ends in `\$` touch the closing fence: `\$$$` is no `$$`
    const pad = math.endsWith("$") ? " " : "";
    this.out += src.slice(this.copied, open) + before + fence + math + pad + fence + after;
    this.copied = end;
    return true;
  }

  /** Whether the text before `at`, as it will be written, ends with a `$`
   *  remark-math reads as a delimiter: one this wrote, the closer of math the
   *  source wrote (escaped or not: math has no escapes), or a `$` after an
   *  even run of backslashes. */
  private endsWithDollar(at: number): boolean {
    const { src } = this;
    if (at === this.copied) return this.out.endsWith("$");
    if (src[at - 1] !== "$") return false;
    if (at === this.mathEnd) return true;
    let k = at - 2;
    while (k >= 0 && src[k] === "\\") k--;
    return (at - 2 - k) % 2 === 0;
  }
}

/** `markdown` with its `\(…\)` and `\[…\]` math in dollar delimiters (see the file comment). */
export function normalizeMathDelimiters(markdown: string): string {
  if (!markdown.includes("\\(") && !markdown.includes("\\[") && !markdown.includes("$$")) return markdown;
  return new Normalizer(markdown).run();
}
