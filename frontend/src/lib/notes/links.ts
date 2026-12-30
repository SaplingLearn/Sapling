/**
 * What a link in the notes points at, and where on the page its panel goes.
 */

/** The schemes a note may link to; anything else is neither made nor opened. */
const OPENABLE = ["https:", "http:", "mailto:"];

function parse(href: string, base?: string): URL | null {
  try { return new URL(href, base); } catch { return null; }
}

/**
 * The address a student typed, completed: https when it names no scheme,
 * mailto when it is an email address, and "" when it is no address at all (a
 * lone word is not one, or a typo would become a link to nowhere).
 */
export function linkAddress(typed: string): string {
  const href = typed.trim();
  if (!href || /\s/.test(href)) return "";
  if (/^(https?:|mailto:)/i.test(href)) return parse(href) ? href : "";
  if (/^[^@/:]+@[^@/:]+\.[^@/:]+$/.test(href)) return `mailto:${href}`;
  const u = parse(`//${href}`, window.location.href);
  if (!u || !/\.[^.]|^localhost$/.test(u.hostname)) return "";
  u.protocol = "https:";
  return u.href;
}

/** A clipboard that holds one web address and nothing else; "" otherwise. */
export function pastedAddress(text: string): string {
  return /^https?:\/\//i.test(text.trim()) ? linkAddress(text) : "";
}

/** The address as the hover card shows it: no scheme, no trailing slash. */
export function shownAddress(href: string): string {
  return href.replace(/^(https?:\/\/|mailto:)/i, "").replace(/\/$/, "");
}

/** Open a link in a new tab, refusing any scheme a note may not link to. */
export function openAddress(a: HTMLAnchorElement): void {
  if (OPENABLE.includes(a.protocol)) window.open(a.href, "_blank", "noopener,noreferrer");
}

/** The link a node is inside, within `root`. */
export function linkAt(root: HTMLElement | null, node: Node | null): HTMLAnchorElement | null {
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  const a = el?.closest("a") ?? null;
  return a && root?.contains(a) ? a : null;
}

/**
 * The rectangle a range occupies on screen.
 *
 * A caret on an empty line has no rectangle of its own: the browser answers
 * all zeros, which is how the link panel used to open in the page's top left
 * corner. The line it sits on stands in for it.
 */
export function rangeRect(range: Range): DOMRect {
  const own = range.getBoundingClientRect?.();
  if (own && (own.width || own.height)) return own;
  const at = range.startContainer;
  const child = at instanceof Element ? at.childNodes[range.startOffset] : null;
  const line = child instanceof HTMLElement && child.tagName !== "BR" ? child : at;
  const el = line instanceof Element ? line : line.parentElement;
  return (el ?? document.body).getBoundingClientRect();
}

/** Just under `rect`, in `box`'s coordinates, kept inside its two edges. */
export function placeUnder(rect: DOMRect, box: DOMRect, width: number): { x: number; y: number } {
  const x = Math.min(rect.left - box.left, box.width - width);
  return { x: Math.max(x, 0), y: rect.bottom - box.top };
}

/** The HTML of a link, with the text it shows escaped. */
export function linkHTML(href: string, text: string): string {
  const a = document.createElement("a");
  a.setAttribute("href", href);
  a.textContent = text;
  return a.outerHTML;
}
