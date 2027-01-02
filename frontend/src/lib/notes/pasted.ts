/**
 * What is pasted or dropped into notes from a page, as a note would write it.
 *
 * A selection on a page brings its buttons, bars and layout along, and the
 * browser puts them into the notes as they are. Of such a selection only the
 * writing is kept.
 */
import DOMPurify from "dompurify";

/** What only a page has. A note's own blocks have buttons too, inside them. */
const PAGE = "main, nav, aside, header, footer, form, button, input, select, textarea, svg, [role=tabpanel], [data-testid]";
const CONTROLS = "nav, button, input, select, textarea, svg, script, style, template, [role=tablist], [role=button], [inert], [aria-hidden=true]";
const BLOCKS = "p, h1, h2, h3, h4, h5, h6, ul, ol, table, blockquote, pre, hr";
const KEPT = [
  "p", "h1", "h2", "h3", "h4", "h5", "h6", "ul", "ol", "li", "blockquote", "pre", "code", "hr", "br",
  "b", "strong", "i", "em", "u", "s", "a", "sub", "sup",
  "table", "thead", "tbody", "tr", "th", "td",
];

/** The writing in `html`, or null when it holds no part of a page and can go in
 *  as it is. */
export function cleanPasted(html: string): string | null {
  if (!html) return null;
  // Not a page that runs or loads anything.
  const { body } = new DOMParser().parseFromString(html, "text/html");
  if (![...body.querySelectorAll(PAGE)].some(el => !el.closest("[data-blk]"))) return null;

  body.querySelectorAll(CONTROLS).forEach(el => el.remove());
  // Innermost first: a box around paragraphs goes, and one around text is a paragraph.
  [...body.querySelectorAll("div, section, article, main, aside, header, footer, form")].reverse().forEach(box => {
    if (box.querySelector(BLOCKS)) { box.replaceWith(...box.childNodes); return; }
    const p = body.ownerDocument.createElement("p");
    p.append(...box.childNodes);
    box.replaceWith(p);
  });
  body.querySelectorAll("p, li, h1, h2, h3, h4, h5, h6").forEach(el => { if (!el.textContent?.trim()) el.remove(); });
  return DOMPurify.sanitize(body.innerHTML, {
    ALLOWED_TAGS: KEPT, ALLOWED_ATTR: ["href", "colspan", "rowspan"], ALLOW_DATA_ATTR: false, ALLOW_ARIA_ATTR: false,
  }).trim();
}

/** Text for a line of its own, such as a title. */
export const oneLine = (text: string): string => text.replace(/\s+/g, " ").trim();
