/**
 * Bring a saved document's blocks up to the current markup.
 *
 * Blocks are stored as the HTML they were inserted with, so older notes still
 * carry controls that have since gone: a table's Edit/Done gate, its bar of
 * row and column buttons, a `.blk-x` remove button with no styles, and a
 * practice question's Show Answer bar. CSS cannot fix an attribute or a dead
 * action. Current markup passes unchanged, apart from questions closing.
 */
import { REMOVE_HANDLE } from "./blocks";
import { loadDecks } from "./decks";
import { loadToggles } from "./toggles";

/** The matrix calculator is gone (owner, 2026-12-28): a saved one becomes an equation with its numbers. */
function matrixToMath(blk: HTMLElement): void {
  const cells = [...blk.querySelectorAll("input")].map(i => (i.getAttribute("value") ?? "").replace(/[^\w.+\-/]/g, ""));
  const n = cells.length === 9 ? 3 : 2;
  const rows = Array.from({ length: n }, (_, r) => cells.slice(r * n, r * n + n).join(" & "));
  const det = /-?[\d.]+/.exec(blk.querySelector(".mx-out")?.textContent ?? "")?.[0];
  const matrix = `\\begin{bmatrix}${rows.join(" \\\\ ")}\\end{bmatrix}`;
  const math = document.createElement("div");
  math.className = "math";
  math.setAttribute("contenteditable", "false");
  math.setAttribute("data-tex", det ? `\\det ${matrix} = ${det}` : matrix);
  blk.replaceWith(math);
}

export function normalizeLegacyBlocks(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>(".blk-x").forEach(x => { x.outerHTML = REMOVE_HANDLE; });
  root.querySelectorAll<HTMLElement>('.blk[data-blk="matrix"]').forEach(matrixToMath);
  loadToggles(root);
  loadDecks(root);

  // A table's controls are drawn over it now, and none are saved with it.
  root.querySelectorAll<HTMLElement>('.blk[data-blk="table"]').forEach(blk => {
    blk.removeAttribute("data-edit");
    blk.removeAttribute("data-active");
    blk.querySelectorAll(".tbl-edit, .tbl-bar, .blk-handle").forEach(n => n.remove());
    const table = blk.querySelector("table");
    table?.removeAttribute("contenteditable");
    // Generated tables come bare; the body is what scrolls a wide one.
    if (table && !table.closest(".blk-body")) {
      const body = document.createElement("div");
      body.className = "blk-body";
      table.replaceWith(body);
      body.append(table);
    }
  });
}
