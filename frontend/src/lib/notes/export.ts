/**
 * Download the notes as a web page or as Markdown.
 *
 * Both are produced from the editor's own DOM rather than from stored HTML,
 * so what is exported is what is on screen, an edited table included. A closed
 * toggle and a deck of flashcards are exported in full: what they hide is part
 * of the notes.
 *
 * Ported from `exportHTML` / `exportMD` in `designs/Sapling Notes.dc.html`.
 */

import { chartRows, chartTitle, kindOf } from "./chartParts";
import { codeText } from "./codeHighlight";
import { ROW } from "./columns";
import { DECK, restDecks } from "./decks";
import assets from "./exportAssets.json";
import { tokenValues } from "./tokens";

/** The chrome that only makes sense while editing. */
const EDITOR_ONLY = [
  ".code-cm", ".code-bar", ".blk-handle", ".tbl-bar", ".tg-arrow", ".fc-side", ".g-head", ".g-side",
  ".pl-zoom", ".ch-tip", ".mq-pop", ".ch-add", ".ch-grip", ".pie-h", ".ch-line", ".ch-empty", ".mslot-key",
].join(", ");

function esc(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * A standalone web page of the notes.
 *
 * KaTeX's stylesheet is linked from the CDN rather than inlined: the file is
 * opened outside the app, where our own stylesheet does not exist, and a
 * 300 KB inline copy in every export is worse than a link that degrades to
 * plain glyphs offline.
 */
export function exportHTML(editor: HTMLElement, title: string, meta: string): string {
  const copy = editor.cloneNode(true) as HTMLElement;
  restDecks(copy);
  copy.querySelectorAll(EDITOR_ONLY).forEach(n => n.remove());
  copy.querySelectorAll("[contenteditable]").forEach(n => n.removeAttribute("contenteditable"));
  // A graph holds a drawing for a function and one for a chart; the page hides one.
  copy.querySelectorAll('.gx[data-kind="fn"] .ch-svg, .gx:not([data-kind="fn"]) :is(.pl-svg, .pl-legend)')
    .forEach(n => n.remove());
  // A chart left open for editing: its parts are no longer buttons.
  copy.querySelectorAll("[data-key]").forEach(n => {
    ["data-key", "tabindex", "role", "aria-label"].forEach(a => n.removeAttribute(a));
  });
  const t = esc(title);
  const page = `<!doctype html><html><head><meta charset="utf-8"><title>${t}</title>`
    + `<link rel="stylesheet" href="${assets.katexStylesheet}">`
    + "<style>body{font-family:Georgia,serif;max-width:760px;margin:48px auto;padding:0 24px;"
    + "line-height:1.6;color:var(--ink-800)}h1,h2,h3{line-height:1.2}"
    + "table{border-collapse:collapse;width:100%}"
    + "td,th{border:1px solid var(--ink-200);padding:6px 10px;text-align:left}"
    + "pre{background:var(--code-bg);color:var(--code-fg);padding:14px;border-radius:8px;overflow:auto}"
    + "a{color:var(--c-sky)}"
    + ".math{text-align:center;margin:12px 0}.blk{margin:16px 0}svg{max-width:100%;height:auto}"
    + ".cols{display:flex;flex-wrap:wrap;gap:0 32px}.col{flex:calc(100 - var(--at,50)) 1 0;min-width:min(100%,220px)}"
    + ".col:first-child{flex-grow:var(--at,50)}"
    + ".tg-title{font-weight:700}.tg-body{margin:4px 0 0 20px}"
    + ".ch-svg text{font-family:sans-serif;fill:var(--ink-600)}.ch-svg .ch-ttl{font:600 18px Georgia,serif}"
    + ".fc-card{border:1px solid var(--ink-200);border-radius:8px;padding:12px 16px;margin:8px 0;break-inside:avoid}"
    + ".fc-front{font-weight:700;padding-bottom:8px}.fc-back{border-top:1px dashed var(--ink-200);padding-top:8px}"
    + ".fc-face{display:block!important;transform:none!important}</style></head>"
    + `<body><h1>${t}</h1><p style="color:var(--text-muted)">${esc(meta)}</p>${copy.innerHTML}</body></html>`;
  // The tokens live in our stylesheet, which the file leaves behind.
  return page.replace("<style>", `<style>${tokenValues(page)}`);
}

/** The inline text of a node, as Markdown. */
function inline(n: Node): string {
  return [...n.childNodes].map(x => {
    if (x.nodeType === 3) return (x as Text).data.replace(/​/g, "");
    const el = x as HTMLElement;
    if (el.classList?.contains("imath")) return `$${el.getAttribute("data-tex")}$`;
    switch (el.tagName) {
      case "STRONG": case "B": return `**${inline(el)}**`;
      case "EM": case "I": return `*${inline(el)}*`;
      case "CODE": return `\`${el.textContent}\``;
      case "A": return `[${inline(el)}](${el.getAttribute("href")})`;
      case "BR": return "";
      default: return inline(el);
    }
  }).join("");
}

/** The notes as Markdown: GFM tables, task lists, `$$` display math. */
export function exportMarkdown(editor: HTMLElement, title: string): string {
  return `${[`# ${title}`, ...markdownLines(editor)].join("\n\n")}\n`;
}

/** A toggle: its title in bold, then all of its content, open or not. */
function toggleLines(blk: HTMLElement): string[] {
  const title = inline(blk.querySelector(".tg-title")!).replace(/\*\*/g, "").trim();
  return [...(title ? [`**${title}**`] : []), ...markdownLines(blk.querySelector(".tg-body")!)];
}

const cell = (v: unknown) => String(v ?? "").replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();

/** A deck of flashcards: a table with a card to a row. */
function deckLines(blk: HTMLElement): string[] {
  const deck = blk.cloneNode(true) as HTMLElement;
  deck.querySelectorAll("br").forEach(br => br.replaceWith(" "));
  const rows = [...deck.querySelectorAll(".fc-card")]
    .map(card => [...card.querySelectorAll(".fc-face")].map(f => cell(inline(f))))
    .filter(sides => sides.some(Boolean))
    .map(sides => `| ${sides.join(" | ")} |`);
  return rows.length ? [["| Front | Back |", "| --- | --- |", ...rows].join("\n")] : [];
}

/** A chart: its title in bold, then its numbers as a table. */
function chartLines(blk: HTMLElement): string[] {
  const rows = chartRows(blk).filter(([l, v]) => l !== "" && Number.isFinite(v));
  const named = rows.some(([, , look]) => look?.name);
  const scatter = kindOf(blk) === "scatter";
  const table = [
    [blk.dataset.x || (scatter ? "x" : "Label"), blk.dataset.y || (scatter ? "y" : "Value"), ...(named ? ["Label"] : [])],
    ...rows.map(([l, v, look]) => [l, v, ...(named ? [look?.name] : [])]),
  ].map(r => `| ${r.map(cell).join(" | ")} |`);
  table.splice(1, 0, `|${" --- |".repeat(named ? 3 : 2)}`);
  const title = chartTitle(blk).trim();
  return [...(title ? [`**${title}**`] : []), ...(rows.length ? [table.join("\n")] : [])];
}

/** The blocks that are written in a way of their own. */
const BLOCK_LINES: Record<string, (blk: HTMLElement) => string[]> = {
  [ROW]: row => [...row.children].flatMap(markdownLines),
  ":has(> .tg-head)": toggleLines,
  ".gx:not([data-kind='fn'])": chartLines,
  [DECK]: deckLines,
};

function markdownLines(root: Element): string[] {
  const out: string[] = [];

  [...root.children].forEach(node => {
    const el = node as HTMLElement;
    const tag = el.tagName;

    if (/^H[1-3]$/.test(tag)) {
      // The document title is the `#`, so the body's H1s start at `##`.
      out.push("#".repeat(+tag[1] + (tag === "H1" ? 1 : 0)) + " " + inline(el));
      return;
    }
    if (tag === "P") {
      const s = inline(el).trim();
      if (s) out.push(s);
      return;
    }
    if (tag === "UL" || tag === "OL") {
      const checklist = el.classList.contains("check");
      out.push([...el.children].map((li, i) => {
        const bullet = tag === "OL"
          ? `${i + 1}. `
          : checklist
            ? ((li as HTMLElement).getAttribute("data-done") === "1" ? "- [x] " : "- [ ] ")
            : "- ";
        return bullet + inline(li).replace(/^✓/, "").trim();
      }).join("\n"));
      return;
    }
    if (tag === "BLOCKQUOTE") { out.push(`> ${inline(el)}`); return; }
    if (tag === "PRE") { out.push("```\n" + (el.textContent || "").trim() + "\n```"); return; }
    if (tag === "HR") { out.push("---"); return; }
    if (el.classList?.contains("math")) {
      out.push(`$$\n${el.getAttribute("data-tex")}\n$$`);
      return;
    }
    const block = Object.keys(BLOCK_LINES).find(sel => el.matches(sel));
    if (block) { out.push(...BLOCK_LINES[block](el)); return; }
    const code = el.querySelector(".code-ed code");
    if (code) {
      const lang = el.dataset.lang ?? "";
      const known = lang === "auto" || lang === "plaintext" ? "" : lang;
      out.push(`\`\`\`${known}\n${codeText(code).replace(/\n+$/, "")}\n\`\`\``);
      return;
    }
    if (el.querySelector?.("table")) {
      const trs = [...el.querySelectorAll("tr")];
      const rows = trs.map(tr => `| ${[...tr.children].map(c => inline(c).trim()).join(" | ")} |`);
      if (rows.length) rows.splice(1, 0, `|${" --- |".repeat(trs[0].children.length)}`);
      out.push(rows.join("\n"));
      return;
    }
    // Anything else (a function graph) contributes its text, with the editor's
    // own glyphs stripped.
    const s = (el.innerText || el.textContent || "").replace(/[×✓]/g, "").trim();
    if (s) out.push(s);
  });

  return out;
}

/** Hand the browser a file to save. */
export function download(name: string, text: string, type: string): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** A file name from a document title, with what a filesystem refuses removed. */
export function fileBase(title: string): string {
  return title.replace(/[\\/:*?"<>|]+/g, "").trim() || "Notes";
}

/**
 * Print to PDF through a new window. There is no PDF writer in the browser,
 * and the print dialog's "Save as PDF" is what the design's PDF item means.
 * A blocked popup falls back to downloading the HTML.
 */
export function printPDF(html: string, fallbackName: string): void {
  const w = window.open("", "_blank");
  if (!w) {
    download(`${fallbackName}.html`, html, "text/html");
    return;
  }
  w.document.write(html);
  w.document.close();
  // The stylesheet and the fonts need a moment before the page is worth printing.
  setTimeout(() => {
    try { w.focus(); w.print(); } catch { /* the user closed it */ }
  }, 600);
}
